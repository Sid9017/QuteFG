//! QA-only entry: real Runtime 1 rlgl/GLES on a surfaceless EGL pbuffer.
//! Interactive play still opens the real raylib DRM window and uses evdev.
use raylib_sys as rl;
use std::{
    ffi::{c_char, c_void},
    ptr::{null, null_mut},
};

type Handle = *mut c_void;
const NONE: i32 = 0x3038;
#[link(name = "libEGL.so.1", kind = "dylib", modifiers = "+verbatim")]
unsafe extern "C" {
    fn eglGetPlatformDisplay(platform: u32, native: Handle, attrs: *const isize) -> Handle;
    fn eglInitialize(display: Handle, major: *mut i32, minor: *mut i32) -> u32;
    fn eglTerminate(display: Handle) -> u32;
    fn eglBindAPI(api: u32) -> u32;
    fn eglChooseConfig(
        display: Handle,
        attrs: *const i32,
        config: *mut Handle,
        count: i32,
        found: *mut i32,
    ) -> u32;
    fn eglCreatePbufferSurface(display: Handle, cfg: Handle, attrs: *const i32) -> Handle;
    fn eglDestroySurface(display: Handle, surface: Handle) -> u32;
    fn eglCreateContext(display: Handle, cfg: Handle, share: Handle, attrs: *const i32) -> Handle;
    fn eglDestroyContext(display: Handle, context: Handle) -> u32;
    fn eglMakeCurrent(display: Handle, draw: Handle, read: Handle, context: Handle) -> u32;
    fn eglGetProcAddress(name: *const c_char) -> Option<unsafe extern "C" fn()>;
    fn eglGetError() -> i32;
}

fn error(op: &str) -> String {
    format!("headless {op} failed (EGL 0x{:04x})", unsafe {
        eglGetError()
    })
}

pub struct Context {
    display: Handle,
    surface: Handle,
    context: Handle,
    rlgl: bool,
}
impl Context {
    pub fn new() -> Result<Self, String> {
        unsafe {
            let display = eglGetPlatformDisplay(0x31dd, null_mut(), null()); // EGL_PLATFORM_SURFACELESS_MESA
            if display.is_null() || eglInitialize(display, null_mut(), null_mut()) == 0 {
                return Err(error("initialize"));
            }
            let mut state = Self {
                display,
                surface: null_mut(),
                context: null_mut(),
                rlgl: false,
            };
            if eglBindAPI(0x30a0) == 0 {
                return Err(error("bind OpenGL ES"));
            }
            let mut cfg = null_mut();
            let mut count = 0;
            let attrs = [
                0x3033, 1, 0x3040, 0x40, 0x3024, 8, 0x3023, 8, 0x3022, 8, NONE,
            ]; // pbuffer, ES3, RGB8
            if eglChooseConfig(display, attrs.as_ptr(), &mut cfg, 1, &mut count) == 0 || count != 1
            {
                return Err(error("choose config"));
            }
            state.surface =
                eglCreatePbufferSurface(display, cfg, [0x3057, 1, 0x3056, 1, NONE].as_ptr());
            if state.surface.is_null() {
                return Err(error("create surface"));
            }
            state.context = eglCreateContext(display, cfg, null_mut(), [0x3098, 3, NONE].as_ptr());
            if state.context.is_null()
                || eglMakeCurrent(display, state.surface, state.surface, state.context) == 0
            {
                return Err(error("create ES3 context"));
            }
            rl::rlLoadExtensions(eglGetProcAddress as *mut c_void);
            rl::rlglInit(super::W, super::PANEL_H);
            state.rlgl = true;
            Ok(state)
        }
    }
}
impl Drop for Context {
    fn drop(&mut self) {
        unsafe {
            if self.rlgl {
                rl::rlglClose();
            }
            eglMakeCurrent(self.display, null_mut(), null_mut(), null_mut());
            if !self.context.is_null() {
                eglDestroyContext(self.display, self.context);
            }
            if !self.surface.is_null() {
                eglDestroySurface(self.display, self.surface);
            }
            eglTerminate(self.display);
        }
    }
}
