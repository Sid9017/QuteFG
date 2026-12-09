//! Resident original 3D poses and pose-matched cast silhouettes. The only
//! texture reads are within two small shadow quads; actors remain indexed meshes.
use super::{
    lighting::Program,
    model::{Actor, Surface, ID, M},
};
use raylib_sys as rl;

const STAGE_VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec4 vertexColor; uniform mat4 mvp; VARY LOW vec3 rgb;
void main(){gl_Position=mvp*vec4(vertexPosition,1.);rgb=vertexColor.rgb;}
"#;
const COLOR_FS: &str = r#"
VARY LOW vec3 rgb;
void main(){OUT=vec4(rgb,1.);}
"#;
const ACTOR_VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec4 vertexColor; uniform mat4 mvp; uniform float shock; VARY LOW vec3 rgb;
void main(){gl_Position=mvp*vec4(vertexPosition*(1./1024.),1.);rgb=mix(vertexColor.rgb,vec3(.235,.182,.258),shock);}
"#;
const SHADOW_VS: &str = r#"
ATTR vec3 vertexPosition; uniform mat4 mvp; uniform mat4 matModel; uniform vec4 tile;
VARY vec2 uv; VARY MED vec2 deckXZ;
void main(){vec4 p=vec4(vertexPosition,1.);uv=tile.xy+vertexPosition.xz*tile.zw;deckXZ=(matModel*p).xz;gl_Position=mvp*p;}
"#;
const SHADOW_FS: &str = r#"
VARY vec2 uv; VARY MED vec2 deckXZ; uniform sampler2D texture0;
void main(){vec2 edge=vec2(6.85,2.1024)-abs(deckXZ);
    if(min(edge.x,edge.y)<0. || dot(edge,vec2(5.65/6.85,1./.72))<.94)discard;
    LOW float mask=TEX(texture0,uv).r;if(mask<.005)discard;
    OUT=vec4(vec3(.770,.814,.855)*mask,mask);}
"#;
struct Atlas(rl::Texture2D);
impl Atlas {
    fn load(png: &[u8]) -> Result<Self, String> {
        unsafe {
            let image = rl::LoadImageFromMemory(c".png".as_ptr(), png.as_ptr(), png.len() as i32);
            if !rl::IsImageValid(image) {
                return Err("invalid cast silhouette atlas".into());
            }
            let tex = rl::LoadTextureFromImage(image);
            rl::UnloadImage(image);
            if !rl::IsTextureValid(tex) {
                return Err("could not allocate cast silhouette atlas".into());
            }
            rl::SetTextureFilter(tex, rl::TextureFilter::TEXTURE_FILTER_BILINEAR as i32);
            Ok(Self(tex))
        }
    }
}
impl Drop for Atlas {
    fn drop(&mut self) {
        unsafe { rl::UnloadTexture(self.0) }
    }
}

pub(super) struct Fast {
    stage: Program,
    actor: Program,
    shadow: Program,
    quad: Surface,
    atlas: [[Atlas; 2]; 2],
    tile: i32,
    shock: i32,
    passes: u8,
}
impl Fast {
    pub(super) fn new() -> Result<Self, String> {
        let stage = Program::load(STAGE_VS, COLOR_FS)?;
        let actor = Program::load(ACTOR_VS, COLOR_FS)?;
        let shadow = Program::load(SHADOW_VS, SHADOW_FS)?;
        let shock = unsafe { rl::GetShaderLocation(actor.0.shader, c"shock".as_ptr()) };
        let tile = unsafe { rl::GetShaderLocation(shadow.0.shader, c"tile".as_ptr()) };
        let atlas = [
            [
                Atlas::load(include_bytes!("../../assets/models/link-shadows.png"))?,
                Atlas::load(include_bytes!(
                    "../../assets/models/link-reversed-shadows.png"
                ))?,
            ],
            [
                Atlas::load(include_bytes!("../../assets/models/pikachu-shadows.png"))?,
                Atlas::load(include_bytes!(
                    "../../assets/models/pikachu-reversed-shadows.png"
                ))?,
            ],
        ];
        let quad = Surface::upload(
            vec![[0., 0., 0.], [0., 0., 1.], [1., 0., 0.], [1., 0., 1.]],
            Vec::new(),
            Vec::new(),
            vec![0, 1, 2, 2, 1, 3],
            false,
        )?;
        let passes = match std::env::var("QUTEFG_FAST_PASS").as_deref() {
            Err(_) | Ok("all") => 7,
            Ok("stage") => 1,
            Ok("shadows") => 2,
            Ok("actors") => 4,
            Ok("no-shadows") => 5,
            Ok(s) => return Err(format!("unknown QUTEFG_FAST_PASS={s}")),
        };
        Ok(Self {
            stage,
            actor,
            shadow,
            quad,
            atlas,
            tile,
            shock,
            passes,
        })
    }
    pub(super) fn draw(
        &self,
        stage: &Surface,
        actors: &[Actor; 2],
        world: &[M; 2],
        reversed: [bool; 2],
        shocked: bool,
    ) {
        if self.passes & 1 != 0 {
            stage.draw(self.stage.0, &ID);
        }
        if self.passes & 2 != 0 {
            // DST_COLOR + ONE_MINUS_SRC_ALPHA preserves the carved seams, brass and
            // opaque framebuffer alpha, even on partially covered silhouette edges.
            unsafe { rl::rlSetBlendMode(rl::rlBlendMode::RL_BLEND_MULTIPLIED as i32) };
            for (i, (a, w)) in actors.iter().zip(world).enumerate() {
                // Same light direction, stage footprint and elevation shift as projecting
                // every posed triangle. The tile contains coverage only, no actor art.
                let m = [
                    4.,
                    0.,
                    0.,
                    w[3] + w[7] * 4.5 / 7. - 1.6,
                    0.,
                    1.,
                    0.,
                    0.009,
                    0.,
                    0.,
                    3.,
                    w[11] - w[7] * 4.8 / 7. - 2.125,
                ];
                let tex = self.atlas[i][usize::from(reversed[i])].0;
                let scale = [192. / tex.width as f32, 48. / tex.height as f32];
                let k = a.frame_index;
                let tile = [
                    (k % 10) as f32 * scale[0],
                    (k / 10) as f32 * scale[1],
                    scale[0],
                    scale[1],
                ];
                unsafe {
                    (*self.shadow.0.maps).texture = tex;
                    rl::SetShaderValue(
                        self.shadow.0.shader,
                        self.tile,
                        tile.as_ptr().cast(),
                        rl::ShaderUniformDataType::SHADER_UNIFORM_VEC4 as i32,
                    );
                }
                self.quad.draw(self.shadow.0, &m);
            }
            unsafe { rl::rlSetBlendMode(rl::rlBlendMode::RL_BLEND_ALPHA as i32) };
        }
        if self.passes & 4 != 0 {
            for (i, (a, w)) in actors.iter().zip(world).enumerate() {
                let s = if i == 0 && shocked { 1f32 } else { 0. };
                unsafe {
                    rl::SetShaderValue(
                        self.actor.0.shader,
                        self.shock,
                        (&s as *const f32).cast(),
                        rl::ShaderUniformDataType::SHADER_UNIFORM_FLOAT as i32,
                    );
                }
                a.surface.draw(self.actor.0, w);
            }
        }
    }
}
