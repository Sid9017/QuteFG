//! Three's Cloud Pass materials, translated to the GL 3.3 / GLES 2 common subset.
//! The shadow framebuffer stores ordinary RG depth in a color attachment so this
//! also works on ES2 devices without depth-texture sampling extensions.
use super::{
    color,
    model::{Actor, M},
    v3,
};
use raylib_sys as rl;
use std::ffi::CString;
// The atlas is aligned to the ground plane: travel along keyDir leaves projected
// XZ unchanged. Fit its window to the duel, rather than clearing a megapixel
// map or clipping distant fighters when the camera tracks toward a stage edge.
const MAP_W: i32 = 512;
const MAP_H: i32 = 256;
const BASIS: &str = r#"
uniform vec4 windowXZ; // projected min XZ, inverse span XZ
vec3 lightCoord(vec3 p){vec2 uv=(p.xz-p.y*vec2(-4.5,4.8)/7.-windowXZ.xy)*windowXZ.zw;
    return vec3(uv.x,1.-uv.y,(6.-p.y)/8.);} // -Z points up in the light's viewport
"#;
const SHADOW_VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec4 vertexColor; uniform mat4 matModel; VARY LOW float flag;
void main(){flag=vertexColor.a;vec3 coord=lightCoord((matModel*vec4(vertexPosition,1.)).xyz);gl_Position=vec4(coord*2.-1.,1.);}
"#;
const SHADOW_FS: &str = r#"
VARY LOW float flag;
void main(){if(flag<.01)discard;float d=255.*gl_FragCoord.z;OUT=vec4(floor(d)/255.,fract(d),0.,1.);}
"#;
const STAGE_VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec4 vertexColor; ATTR vec3 vertexNormal; uniform mat4 mvp;
VARY LOW vec4 sun; VARY LOW vec3 shade; VARY vec2 uv;
void main(){sun=vertexColor;shade=vertexNormal;uv=lightCoord(vertexPosition).xy;gl_Position=mvp*vec4(vertexPosition,1.);}
"#;
const STAGE_FS: &str = r#"
VARY LOW vec4 sun; VARY LOW vec3 shade; VARY vec2 uv; uniform sampler2D texture0;
void main(){LOW vec3 c=sun.rgb;
    // Every fighter is above the flat deck. Blue is a coverage mask, so ONE
    // hardware-filtered read gives a soft cast silhouette even across seams.
    // Distant ridges and all geometry outside the atlas require no samples.
    if(sun.a>.5 && all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.))))
        c=mix(shade,c,TEX(texture0,uv).b);
    OUT=vec4(c,1.);}
"#;
const VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec4 vertexColor; ATTR vec3 vertexNormal;
uniform mat4 mvp; uniform mat4 matModel; uniform vec3 eye; uniform float silhouette;
VARY MED vec3 sun; VARY MED vec3 shade; VARY vec3 uvw;
const float invPi=.318309886;
vec3 toLinear(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));}
vec3 toSrgb(vec3 c){return mix(12.92*c,1.055*pow(max(c,vec3(0.)),vec3(.41666))-.055,step(vec3(.0031308),c));}
// Same GGX term as the source for the actors' roughness of 1: D = 1/pi,
// and the two square roots in the visibility term are identically 1.
vec3 direct(vec3 rgb,vec3 l,vec3 irradiance,vec3 n,vec3 v){
    float nl=max(dot(n,l),0.),nv=max(dot(n,v),0.),vh=max(dot(v,normalize(l+v)),0.);
    float f=.04+.96*exp2((-5.55473*vh-6.98316)*vh);
    return nl*irradiance*invPi*(rgb+f*.5/max(nl+nv,.00001));}
void main(){vec3 world=(matModel*vec4(vertexPosition,1.)).xyz;
    gl_Position=mvp*vec4(vertexPosition,1.);
    vec3 n=normalize(mat3(matModel)*vertexNormal); uvw=lightCoord(world+.012*n);
    vec3 base=vertexColor.rgb,lit=base;
    if(silhouette>.5){base=vec3(48.,32.,55.)/255.;lit=base;}
    else if(vertexColor.a>.01){vec3 rgb=toLinear(base),v=normalize(eye-world);
        vec3 ambient=rgb*invPi*1.48*mix(vec3(.462077,.597202,.672443),vec3(1.,.913099,.715694),.5+.5*n.y);
        ambient+=direct(rgb,vec3(.70710678,.42426407,-.56568542),.65*vec3(.545724,.768151,1.),n,v);
        if(vertexColor.a<.4)ambient+=.4*vec3(1.,.603827,.056128);
        base=toSrgb(ambient);
        lit=toSrgb(ambient+direct(rgb,vec3(-.468419742,.728652932,.499647725),2.*vec3(1.,.730461,.445201),n,v));}
    float fog=exp(-.000625*gl_Position.w*gl_Position.w);
    vec3 mist=vec3(203.,212.,211.)/255.;sun=mix(mist,lit,fog);shade=mix(mist,base,fog);}
"#;
const FS: &str = r#"
VARY MED vec3 sun; VARY MED vec3 shade; VARY vec3 uvw; uniform sampler2D texture0;
float visible(vec2 uv){vec2 rg=TEX(texture0,uv).rg;return step(uvw.z-.0007,rg.r+rg.g/255.);}
void main(){// Sample depth at exact texel centers; only actors need depth comparisons.
    vec2 texel=vec2(1./512.,1./256.),pix=uvw.xy/texel-.5,t=fract(pix),uv=(floor(pix)+.5)*texel;
    float v=mix(mix(visible(uv),visible(uv+vec2(texel.x,0.)),t.x),
                mix(visible(uv+vec2(0.,texel.y)),visible(uv+texel),t.x),t.y);
    OUT=vec4(mix(shade,sun,v),1.);}
"#;

// The deck never rotates; the camera slides parallel to it. Fog depth is exact
// for every camera X. Only the very weak view-dependent stone highlight is
// baked using the camera looking straight across each slab. Both sRGB lighting
// endpoints are computed once, not on every foreground fragment every frame.
pub(super) fn stage_light(p: [f32; 3], n: [f32; 3], rgba: [u8; 4]) -> ([u8; 4], [f32; 3]) {
    type V = [f32; 3];
    fn dot(a: V, b: V) -> f32 {
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    }
    fn unit(a: V) -> V {
        let k = dot(a, a).max(1e-12).sqrt().recip();
        a.map(|x| x * k)
    }
    fn linear(x: f32) -> f32 {
        if x < 0.04045 {
            x / 12.92
        } else {
            ((x + 0.055) / 1.055).powf(2.4)
        }
    }
    fn srgb(x: f32) -> f32 {
        if x < 0.0031308 {
            12.92 * x
        } else {
            1.055 * x.powf(1. / 2.4) - 0.055
        }
    }
    let c: V = std::array::from_fn(|i| f32::from(rgba[i]) / 255.);
    let n = unit(n);
    let v = unit([0., 3.12 - p[1], 11.65 - p[2]]);
    let (mut sun, mut shade) = (c, c);
    if rgba[3] != 0 {
        let rgb = c.map(linear);
        let direct = |l: V, intensity: V| -> V {
            let h = unit(std::array::from_fn(|i| l[i] + v[i]));
            let nl = dot(n, l).max(0.);
            let nv = dot(n, v).max(0.);
            let nh = dot(n, h).max(0.);
            let vh = dot(v, h).max(0.);
            let a2 = 0.92_f32.powi(4);
            let vis = 0.5
                / (nl * (a2 + (1. - a2) * nv * nv).sqrt() + nv * (a2 + (1. - a2) * nl * nl).sqrt())
                    .max(1e-6);
            let d = nh * nh * (a2 - 1.) + 1.;
            let f = 0.04 + 0.96 * ((-5.55473 * vh - 6.98316) * vh).exp2();
            std::array::from_fn(|i| {
                nl * intensity[i] * std::f32::consts::FRAC_1_PI * (rgb[i] + f * vis * a2 / (d * d))
            })
        };
        let key = direct(unit([-4.5, 7., 4.8]), [2., 1.460922, 0.890402]);
        let fill = direct(
            unit([5., 3., -4.]),
            [0.545724, 0.768151, 1.].map(|x| 0.65 * x),
        );
        let sky = [1., 0.913099, 0.715694];
        let ground = [0.462077, 0.597202, 0.672443];
        for i in 0..3 {
            let hemi = ground[i] + (sky[i] - ground[i]) * (0.5 + 0.5 * n[1]);
            let emission = if rgba[3] == 64 {
                [0.4, 0.241531, 0.022451][i]
            } else {
                0.
            };
            let base = rgb[i] * std::f32::consts::FRAC_1_PI * 1.48 * hemi + fill[i] + emission;
            shade[i] = srgb(base);
            sun[i] = srgb(base + key[i]);
        }
    }
    let depth = dot([0., 3.12 - p[1], 11.65 - p[2]], unit([0., 1.66, 11.65]));
    let transmission = (-0.000625 * depth * depth).exp();
    let mist = [203., 212., 211.].map(|x| x / 255.);
    let mut bytes = rgba;
    for i in 0..3 {
        shade[i] = mist[i] + (shade[i] - mist[i]) * transmission;
        bytes[i] = ((mist[i] + (sun[i] - mist[i]) * transmission) * 255.).round() as u8;
    }
    (bytes, shade)
}
pub(super) struct Program(pub(super) rl::Material);
impl Program {
    pub(super) fn load(v: &str, f: &str) -> Result<Self, String> {
        let es = unsafe { rl::rlGetVersion() } >= rl::rlGlVersion::RL_OPENGL_ES_20 as i32;
        let header = if es {
            "#version 100\nprecision highp float;\n#define LOW lowp\n#define MED mediump\n"
        } else {
            "#version 330\n#define LOW\n#define MED\n"
        };
        let vs = if es {
            "#define ATTR attribute\n#define VARY varying\n"
        } else {
            "#define ATTR in\n#define VARY out\n"
        };
        let fs = if es {
            "#define VARY varying\n#define OUT gl_FragColor\n#define TEX texture2D\n"
        } else {
            "#define VARY in\nout vec4 frag;\n#define OUT frag\n#define TEX texture\n"
        };
        let vs = CString::new([header, vs, BASIS, v].concat()).unwrap();
        let fs = CString::new([header, fs, BASIS, f].concat()).unwrap();
        unsafe {
            let shader = rl::LoadShaderFromMemory(vs.as_ptr(), fs.as_ptr());
            if shader.id == 0 || shader.id == rl::rlGetShaderIdDefault() {
                return Err("Cloud Pass shader failed to compile (check raylib log)".into());
            }
            let mut material = rl::LoadMaterialDefault();
            if material.maps.is_null() {
                rl::UnloadShader(shader);
                return Err("cannot allocate native art material".into());
            }
            material.shader = shader;
            Ok(Self(material))
        }
    }
}
impl Drop for Program {
    fn drop(&mut self) {
        unsafe {
            // maps[0] can borrow the shadow target: its framebuffer, not this material, owns that texture.
            (*self.0.maps).texture.id = rl::rlGetTextureIdDefault();
            rl::UnloadMaterial(self.0);
        }
    }
}
pub(super) struct Lighting {
    lit: Program,
    stage: Program,
    windows: [i32; 3],
    depth: Program,
    map: rl::RenderTexture2D,
    eye: i32,
    silhouette: i32,
}
impl Lighting {
    pub fn new() -> Result<Self, String> {
        let lit = Program::load(VS, FS)?;
        let depth = Program::load(SHADOW_VS, SHADOW_FS)?;
        let stage = Program::load(STAGE_VS, STAGE_FS)?;
        unsafe {
            let map = rl::LoadRenderTexture(MAP_W, MAP_H);
            if !rl::IsRenderTextureValid(map) {
                return Err("cannot allocate directional shadow framebuffer".into());
            }
            rl::SetTextureFilter(
                map.texture,
                rl::TextureFilter::TEXTURE_FILTER_BILINEAR as i32,
            );
            (*lit.0.maps).texture = map.texture;
            (*stage.0.maps).texture = map.texture;
            let windows = [&lit, &stage, &depth]
                .map(|p| rl::GetShaderLocation(p.0.shader, c"windowXZ".as_ptr()));
            let eye = rl::GetShaderLocation(lit.0.shader, c"eye".as_ptr());
            let silhouette = rl::GetShaderLocation(lit.0.shader, c"silhouette".as_ptr());
            Ok(Self {
                lit,
                stage,
                windows,
                depth,
                map,
                eye,
                silhouette,
            })
        }
    }
    pub fn stage(&self) -> rl::Material {
        self.stage.0
    }
    pub fn material(&self) -> rl::Material {
        self.lit.0
    }
    pub fn eye(&self, p: rl::Vector3) {
        unsafe {
            rl::SetShaderValue(
                self.lit.0.shader,
                self.eye,
                (&p as *const rl::Vector3).cast(),
                rl::ShaderUniformDataType::SHADER_UNIFORM_VEC3 as i32,
            )
        }
    }
    pub fn shocked(&self, on: bool) {
        let n = if on { 1f32 } else { 0. };
        unsafe {
            rl::SetShaderValue(
                self.lit.0.shader,
                self.silhouette,
                (&n as *const f32).cast(),
                rl::ShaderUniformDataType::SHADER_UNIFORM_FLOAT as i32,
            )
        }
    }
    pub fn shadows(&self, actors: &[Actor; 2], world: &[M; 2]) {
        unsafe {
            // Include the horizontal travel of the cast shadow as a fighter jumps.
            let x = world.map(|m| m[3] + m[7] * 4.5 / 7.);
            let z = world.map(|m| -m[7] * 4.8 / 7.);
            let x0 = x[0].min(x[1]) - 2.;
            let z0 = z[0].min(z[1]) - 3.4;
            let bounds = [
                x0,
                z0,
                1. / (x[0].max(x[1]) + 3.6 - x0),
                1. / (z[0].max(z[1]) + 1.5 - z0),
            ];
            for (p, loc) in [&self.lit, &self.stage, &self.depth]
                .into_iter()
                .zip(self.windows)
            {
                rl::SetShaderValue(
                    p.0.shader,
                    loc,
                    bounds.as_ptr().cast(),
                    rl::ShaderUniformDataType::SHADER_UNIFORM_VEC4 as i32,
                );
            }
            rl::BeginTextureMode(self.map);
            rl::ClearBackground(color(255, 255, 255, 255));
            rl::BeginMode3D(rl::Camera3D {
                position: v3([-4.5, 7., 4.8]),
                target: v3([0.; 3]),
                up: v3([0., 1., 0.]),
                fovy: 11.,
                projection: 1,
            });
            rl::rlSetCullFace(rl::rlCullMode::RL_CULL_FACE_FRONT as i32);
            for (a, w) in actors.iter().zip(world) {
                a.surface.draw(self.depth.0, w)
            }
            rl::rlSetCullFace(rl::rlCullMode::RL_CULL_FACE_BACK as i32);
            rl::EndMode3D();
            rl::EndTextureMode();
        }
    }
}
impl Drop for Lighting {
    fn drop(&mut self) {
        unsafe { rl::UnloadRenderTexture(self.map) }
    }
}
