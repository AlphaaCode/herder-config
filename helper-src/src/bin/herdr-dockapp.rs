//! herdr-dockapp: keeps another program's own window (MobaXterm) glued over a block of the Herdr app.
//!
//! The `alpha-app` mod talks to it through two JSON files in one state folder per program:
//!   view.json    block -> helper  {visible, x, y, width, height, program, class, launch}
//!                (x, y, width, height: the block's area in Herdr's window px; a new `launch` value may start the program)
//!   status.json  helper -> block  {state: "starting" | "running" | "closed" | "failed", error?}
//!
//! `herdr-dockapp start <dir>` starts the helper detached; `run <dir>` is the helper itself, one per folder.
//! It never closes the program: when Herdr is gone the window gets its frame back and stays open.

#![cfg_attr(windows, windows_subsystem = "windows")]

use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};
use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, RECT};
use windows_sys::Win32::System::Threading::CreateMutexW;
use windows_sys::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

#[allow(dead_code)]
#[path = "../win.rs"]
mod win;

const FRAME: isize = (WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX) as isize;
const TASKBAR: isize = WS_EX_APPWINDOW as isize;

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct View {
    visible: bool,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    program: String,
    class: String,
    launch: u64,
}

/// What the window looked like before it was docked.
struct Before {
    owner: isize,
    placement: WINDOWPLACEMENT,
}

#[derive(Default)]
struct App {
    dir: PathBuf,
    herdr: isize,
    herdr_lost: Option<Instant>,
    stamp: Option<SystemTime>,
    view: View,
    launched: Option<u64>,
    started: Option<Instant>,
    hwnd: isize,
    before: Option<Before>,
    rect: Option<(i32, i32, i32, i32)>,
    shown: bool,
    checked: Option<Instant>,
    status: String,
}

fn long(h: isize, i: WINDOW_LONG_PTR_INDEX) -> isize {
    unsafe { GetWindowLongPtrW(h as HWND, i) }
}

fn set_long(h: isize, i: WINDOW_LONG_PTR_INDEX, v: isize) {
    if long(h, i) != v {
        unsafe { SetWindowLongPtrW(h as HWND, i, v) };
    }
}

/// The program's main window. One that is still hidden is not ready, unless an earlier helper docked and hid it.
fn find(class: &str, program: &str) -> isize {
    let class: Vec<u16> = class.encode_utf16().chain([0]).collect();
    let mut h: HWND = std::ptr::null_mut();
    loop {
        h = unsafe { FindWindowExW(std::ptr::null_mut(), h, class.as_ptr(), std::ptr::null()) };
        if h.is_null() {
            return 0;
        }
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(h, &mut pid) };
        // Class names are not unique, so it has to be this program's own window.
        if !win::exe_name(pid).is_some_and(|exe| exe.eq_ignore_ascii_case(program)) {
            continue;
        }
        let docked = long(h as isize, GWL_STYLE) & WS_CAPTION as isize == 0;
        if docked || unsafe { IsWindowVisible(h) } != 0 {
            return h as isize;
        }
    }
}

impl App {
    /// False when it is time to quit.
    fn tick(&mut self) -> bool {
        if !win::is_window(self.herdr) {
            self.herdr = win::find_herdr().unwrap_or(0);
            self.checked = None;
            if self.herdr == 0 {
                return self.herdr_lost.get_or_insert_with(Instant::now).elapsed() < Duration::from_secs(5);
            }
            self.herdr_lost = None;
        }
        self.read_view();
        if self.hwnd != 0 && !win::is_window(self.hwnd) {
            (self.hwnd, self.before, self.rect, self.shown) = (0, None, None, false);
        }
        if self.hwnd == 0 && self.view.visible {
            self.hwnd = find(&self.view.class, &self.view.program);
            self.checked = None;
            if self.hwnd == 0 {
                self.launch();
            }
        }
        if self.hwnd != 0 {
            self.launched = Some(self.view.launch);
            self.started = None;
            self.say("running", None);
            // Talking to a hung window would hang this helper too; try again next time.
            if unsafe { IsHungAppWindow(self.hwnd as HWND) } == 0 {
                self.place();
            }
        }
        true
    }

    fn read_view(&mut self) {
        let path = self.dir.join("view.json");
        let Ok(stamp) = std::fs::metadata(&path).and_then(|m| m.modified()) else { return };
        if self.stamp == Some(stamp) {
            return;
        }
        // Half-written: the stamp is not kept, so the next tick reads it again.
        let Some(view) = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()) else { return };
        self.view = view;
        self.stamp = Some(stamp);
    }

    fn launch(&mut self) {
        if self.launched == Some(self.view.launch) {
            // Asked already. No window after a while means the person closed it, or it never came up.
            if self.started.map_or(true, |t| t.elapsed() > Duration::from_secs(60)) && self.status != "failed" {
                self.say("closed", None);
            }
            return;
        }
        self.launched = Some(self.view.launch);
        let program = Path::new(&self.view.program);
        let mut cmd = std::process::Command::new(program);
        if let Some(folder) = program.parent() {
            cmd.current_dir(folder);
        }
        match cmd.spawn() {
            Ok(_) => {
                self.started = Some(Instant::now());
                self.say("starting", None);
            }
            Err(e) => self.say("failed", Some(e.to_string())),
        }
    }

    fn place(&mut self) {
        let v = &self.view;
        let h = self.hwnd as HWND;
        if win::is_iconic(self.herdr) {
            return; // Windows hides an owned window with its owner
        }
        if !v.visible || v.width <= 40.0 || v.height <= 40.0 {
            if self.shown {
                unsafe { ShowWindowAsync(h, SW_HIDE) };
                self.shown = false;
            }
            return;
        }
        let scale = win::dpi(self.herdr) as f64 / 96.0;
        let (ox, oy) = win::client_origin(self.herdr);
        let px = |n: f64| (n * scale).round() as i32;
        let rect = (ox + px(v.x), oy + px(v.y), px(v.width), px(v.height));

        // The program can move, maximize or restyle itself, so look again every second.
        let check = self.checked.map_or(true, |t| t.elapsed() > Duration::from_secs(1));
        if check {
            self.checked = Some(Instant::now());
            self.dock();
        }
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let moved = check && unsafe { GetWindowRect(h, &mut r) } != 0 && (r.left, r.top, r.right - r.left, r.bottom - r.top) != rect;
        if self.rect != Some(rect) || !self.shown || moved {
            let flags = SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_SHOWWINDOW | SWP_FRAMECHANGED | SWP_ASYNCWINDOWPOS;
            unsafe { SetWindowPos(h, std::ptr::null_mut(), rect.0, rect.1, rect.2, rect.3, flags) };
            self.rect = Some(rect);
            self.shown = true;
        }
    }

    /// No frame, no taskbar button, and always just above Herdr's window.
    fn dock(&mut self) {
        let h = self.hwnd;
        if self.before.is_none() && long(h, GWL_STYLE) & WS_CAPTION as isize == WS_CAPTION as isize {
            let mut placement: WINDOWPLACEMENT = unsafe { std::mem::zeroed() };
            placement.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
            unsafe { GetWindowPlacement(h as HWND, &mut placement) };
            self.before = Some(Before { owner: long(h, GWLP_HWNDPARENT), placement });
        }
        if unsafe { IsZoomed(h as HWND) } != 0 || win::is_iconic(h) {
            unsafe { ShowWindow(h as HWND, SW_SHOWNOACTIVATE) };
        }
        set_long(h, GWL_STYLE, long(h, GWL_STYLE) & !FRAME);
        set_long(h, GWL_EXSTYLE, long(h, GWL_EXSTYLE) & !TASKBAR);
        set_long(h, GWLP_HWNDPARENT, self.herdr);
        win::round(h);
    }

    /// Give the window back as a normal one.
    fn release(&mut self) {
        let h = self.hwnd;
        if h == 0 || !win::is_window(h) || unsafe { IsHungAppWindow(h as HWND) } != 0 {
            return;
        }
        set_long(h, GWLP_HWNDPARENT, self.before.as_ref().map_or(0, |b| b.owner));
        set_long(h, GWL_STYLE, long(h, GWL_STYLE) | FRAME);
        set_long(h, GWL_EXSTYLE, long(h, GWL_EXSTYLE) | TASKBAR);
        let flags = SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED | SWP_SHOWWINDOW;
        unsafe { SetWindowPos(h as HWND, std::ptr::null_mut(), 0, 0, 0, 0, flags) };
        if let Some(b) = &self.before {
            unsafe { SetWindowPlacement(h as HWND, &b.placement) };
        }
    }

    fn say(&mut self, state: &str, error: Option<String>) {
        if self.status != state {
            self.status = state.into();
            let _ = std::fs::write(self.dir.join("status.json"), serde_json::json!({ "state": state, "error": error }).to_string());
        }
    }
}

/// True for the first helper on this folder; the mutex lives until the process ends.
fn single_instance(dir: &Path) -> bool {
    let leaf = dir.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let name: Vec<u16> = format!("Local\\herdr-dockapp-{leaf}\0").encode_utf16().collect();
    unsafe {
        let m = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
        !m.is_null() && GetLastError() != ERROR_ALREADY_EXISTS
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (Some(cmd), Some(dir)) = (args.get(1), args.get(2).map(PathBuf::from)) else { std::process::exit(2) };
    let _ = std::fs::create_dir_all(&dir);
    match cmd.as_str() {
        "start" if win::spawn_detached(&dir).is_ok() => {}
        "run" if single_instance(&dir) => {
            unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
            let mut app = App { dir, ..Default::default() };
            while app.tick() {
                std::thread::sleep(Duration::from_millis(30));
            }
            app.release();
        }
        "run" => {}
        _ => std::process::exit(1),
    }
}
