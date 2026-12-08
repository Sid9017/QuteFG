//! Coverage MSAA shades at the 640×360 playfield resolution, not at four times its area.
//! The raylib texture is the single-sample resolve target, not the multisampled target.
use raylib_sys as rl;
use std::ffi::{c_char, CStr};

const FRAMEBUFFER: u32 = 0x8d40;
const READ: u32 = 0x8ca8;
const DRAW: u32 = 0x8ca9;
const RENDERBUFFER: u32 = 0x8d41;
const COLOR: u32 = 0x8ce0;
const DEPTH: u32 = 0x8d00;

#[cfg_attr(target_os = "macos", link(name = "OpenGL", kind = "framework"))]
#[cfg_attr(
    all(target_os = "linux", feature = "gizlet-os"),
    link(name = "libGLESv2.so.2", kind = "dylib", modifiers = "+verbatim")
)]
#[cfg_attr(
    all(target_os = "linux", not(feature = "gizlet-os")),
    link(name = "GL")
)]
unsafe extern "C" {
    fn glGenFramebuffers(n: i32, ids: *mut u32);
    fn glBindFramebuffer(target: u32, id: u32);
    fn glCheckFramebufferStatus(target: u32) -> u32;
    fn glGenRenderbuffers(n: i32, ids: *mut u32);
    fn glBindRenderbuffer(target: u32, id: u32);
    fn glRenderbufferStorageMultisample(target: u32, samples: i32, format: u32, w: i32, h: i32);
    fn glGetRenderbufferParameteriv(target: u32, pname: u32, result: *mut i32);
    fn glFramebufferRenderbuffer(target: u32, attachment: u32, kind: u32, id: u32);
    fn glBlitFramebuffer(
        x0: i32,
        y0: i32,
        x1: i32,
        y1: i32,
        dx0: i32,
        dy0: i32,
        dx1: i32,
        dy1: i32,
        mask: u32,
        filter: u32,
    );
    fn glDeleteRenderbuffers(n: i32, ids: *const u32);
    fn glDeleteFramebuffers(n: i32, ids: *const u32);
    fn glGetIntegerv(pname: u32, result: *mut i32);
    fn glGetString(name: u32) -> *const c_char;
    fn glFinish();
    #[cfg(all(target_os = "linux", feature = "gizlet-os"))]
    fn glInvalidateFramebuffer(target: u32, n: i32, attachments: *const u32);
}

pub(super) fn driver() -> String {
    unsafe {
        let info = |key| {
            let p = glGetString(key);
            if p.is_null() {
                "unknown".to_owned()
            } else {
                CStr::from_ptr(p).to_string_lossy().into_owned()
            }
        };
        format!("{} / {}", info(0x1f01), info(0x1f02))
    }
}
/// Only the explicit benchmark drains the GPU. Never stall interactive play for telemetry.
pub(super) fn finish() {
    unsafe {
        rl::rlDrawRenderBatchActive();
        glFinish()
    }
}

pub(super) struct Msaa {
    id: u32,
    buffers: [u32; 2],
    pub samples: i32,
}
impl Msaa {
    pub fn new(w: i32, h: i32) -> Option<Self> {
        unsafe {
            let mut limit = 0;
            glGetIntegerv(0x8d57, &mut limit); // GL_MAX_SAMPLES
            if limit < 2 {
                return None;
            }
            let mut f = Self {
                id: 0,
                buffers: [0; 2],
                samples: 0,
            };
            glGenFramebuffers(1, &mut f.id);
            glGenRenderbuffers(2, f.buffers.as_mut_ptr());
            if f.id == 0 || f.buffers.contains(&0) {
                return None;
            }
            glBindFramebuffer(FRAMEBUFFER, f.id);
            for (i, (attachment, format)) in
                [(COLOR, 0x8058), (DEPTH, 0x81a5)].into_iter().enumerate()
            {
                // RGBA8 / DEPTH16
                glBindRenderbuffer(RENDERBUFFER, f.buffers[i]);
                glRenderbufferStorageMultisample(RENDERBUFFER, 2, format, w, h);
                glFramebufferRenderbuffer(FRAMEBUFFER, attachment, RENDERBUFFER, f.buffers[i]);
                if i == 0 {
                    glGetRenderbufferParameteriv(RENDERBUFFER, 0x8cab, &mut f.samples);
                }
            }
            let ok = glCheckFramebufferStatus(FRAMEBUFFER) == 0x8cd5 && f.samples >= 2;
            glBindRenderbuffer(RENDERBUFFER, 0);
            glBindFramebuffer(FRAMEBUFFER, 0);
            ok.then_some(f)
        }
    }
    pub fn target(&self, mut geometry: rl::RenderTexture2D) -> rl::RenderTexture2D {
        geometry.id = self.id;
        geometry
    }
    pub fn resolve(&self, dest: rl::RenderTexture2D) {
        unsafe {
            let (w, h) = (dest.texture.width, dest.texture.height);
            glBindFramebuffer(READ, self.id);
            glBindFramebuffer(DRAW, dest.id);
            #[cfg(all(target_os = "linux", feature = "gizlet-os"))]
            glInvalidateFramebuffer(READ, 1, &DEPTH);
            glBlitFramebuffer(0, 0, w, h, 0, 0, w, h, 0x4000, 0x2600); // COLOR_BUFFER_BIT / NEAREST: no scaling
            #[cfg(all(target_os = "linux", feature = "gizlet-os"))]
            glInvalidateFramebuffer(READ, 1, &COLOR);
            glBindFramebuffer(FRAMEBUFFER, 0);
        }
    }
}
impl Drop for Msaa {
    fn drop(&mut self) {
        unsafe {
            glDeleteRenderbuffers(2, self.buffers.as_ptr());
            glDeleteFramebuffers(1, &self.id);
        }
    }
}
