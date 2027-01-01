//! Shell integration lives on the window thread. No user data is passed by pointer.
use std::{
    mem::size_of,
    ptr::null,
    sync::atomic::{AtomicBool, Ordering},
};
use windows_sys::{
    Win32::{
        Foundation::*,
        UI::{Shell::*, WindowsAndMessaging::*},
    },
    core::w,
};
const CALLBACK: u32 = WM_APP + 71;
pub static EXIT: AtomicBool = AtomicBool::new(false);
pub static RU: AtomicBool = AtomicBool::new(false);
fn wide<const N: usize>(s: &str) -> [u16; N] {
    let mut a = [0; N];
    for (to, ch) in a[..N - 1].iter_mut().zip(s.encode_utf16()) {
        *to = ch;
    }
    a
}
fn base(handle: HWND) -> NOTIFYICONDATAW {
    NOTIFYICONDATAW {
        cbSize: size_of::<NOTIFYICONDATAW>() as u32,
        hWnd: handle,
        uID: 1,
        ..Default::default()
    }
}
fn add(handle: HWND) -> bool {
    // SAFETY: process resource 1 is a shared icon; Shell copies the descriptor.
    unsafe {
        let data = NOTIFYICONDATAW {
            uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP,
            uCallbackMessage: CALLBACK,
            hIcon: LoadIconW(
                windows_sys::Win32::System::LibraryLoader::GetModuleHandleW(null()),
                std::ptr::without_provenance(1),
            ),
            szTip: wide("Orbita Online"),
            ..base(handle)
        };
        Shell_NotifyIconW(NIM_ADD, &data) != 0
    }
}
pub fn notify(handle: HWND, text: &str, sound: bool) {
    let data = NOTIFYICONDATAW {
        uFlags: NIF_INFO,
        szInfoTitle: wide("Orbita Online"),
        szInfo: wide(text),
        dwInfoFlags: if sound {
            NIIF_INFO
        } else {
            NIIF_INFO | NIIF_NOSOUND
        },
        ..base(handle)
    };
    // SAFETY: data and its strings remain valid until Shell returns.
    unsafe {
        Shell_NotifyIconW(NIM_MODIFY, &data);
    }
}
pub fn attach(handle: HWND) -> bool {
    // SAFETY: this runs on the owning UI thread, before entering the event loop.
    unsafe {
        let restart = RegisterWindowMessageW(w!("TaskbarCreated"));
        SetWindowSubclass(handle, Some(callback), 1, restart as usize) != 0 && add(handle)
    }
}
unsafe extern "system" fn callback(
    h: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _: usize,
    restart: usize,
) -> LRESULT {
    // SAFETY: HWND and message data are supplied by comctl32 for this live window.
    unsafe {
        if msg == WM_NCDESTROY {
            Shell_NotifyIconW(NIM_DELETE, &base(h));
            RemoveWindowSubclass(h, Some(callback), 1);
        } else if restart != 0 && msg == restart as u32 {
            if !add(h) {
                ShowWindow(h, SW_RESTORE);
            }
        } else if msg == CALLBACK {
            let mut open = matches!(lparam as u32, WM_LBUTTONUP | NIN_BALLOONUSERCLICK);
            if lparam as u32 == WM_RBUTTONUP {
                let menu = CreatePopupMenu();
                let mut pos = POINT::default();
                let ru = RU.load(Ordering::Relaxed);
                AppendMenuW(
                    menu,
                    MF_STRING,
                    1,
                    if ru {
                        w!("Открыть Orbita")
                    } else {
                        w!("Open Orbita")
                    },
                );
                AppendMenuW(
                    menu,
                    MF_STRING,
                    2,
                    if ru { w!("Выйти") } else { w!("Exit") },
                );
                GetCursorPos(&mut pos);
                SetForegroundWindow(h);
                let cmd = TrackPopupMenu(
                    menu,
                    TPM_RETURNCMD | TPM_RIGHTBUTTON,
                    pos.x,
                    pos.y,
                    0,
                    h,
                    null(),
                );
                DestroyMenu(menu);
                if cmd == 2 {
                    EXIT.store(true, Ordering::Relaxed);
                    PostMessageW(h, WM_CLOSE, 0, 0);
                }
                open = cmd == 1;
            }
            if open {
                ShowWindow(h, SW_RESTORE);
                SetForegroundWindow(h);
            }
            return 0;
        }
        DefSubclassProc(h, msg, wparam, lparam)
    }
}
