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
const SHADOW: i32 = 1024;
const BASIS: &str = r#"
const vec3 keyDir=vec3(-.468419742,.728652932,.499647725);
vec3 lightCoord(vec3 p){return vec3(dot(p,vec3(.729537204,0.,.683941129))/14.+.5,
    dot(p,vec3(.498355709,.684883132,-.531579423))/11.+.5,(9.606768447-dot(p,keyDir)-.1)/21.9);}
"#;
const SHADOW_VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec4 vertexColor; uniform mat4 matModel; VARY float flag;
void main(){flag=vertexColor.a;vec3 clip=lightCoord((matModel*vec4(vertexPosition,1.)).xyz);gl_Position=vec4(clip*2.-1.,1.);}
"#;
const SHADOW_FS: &str = r#"
VARY float flag;
void main(){if(flag<.01)discard;float d=255.*gl_FragCoord.z;OUT=vec4(floor(d)/255.,fract(d),0.,1.);}
"#;
const VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec4 vertexColor; ATTR vec3 vertexNormal;
uniform mat4 mvp;uniform mat4 matModel;uniform mat4 matView;uniform mat4 matNormal;
VARY vec3 rgb;VARY vec3 normal;VARY vec3 world;VARY vec3 shadowUVW;VARY float depth;VARY float flag;
vec3 toLinear(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));}
void main(){world=(matModel*vec4(vertexPosition,1.)).xyz;normal=normalize((matNormal*vec4(vertexNormal,0.)).xyz);
    rgb=toLinear(vertexColor.rgb);flag=vertexColor.a;shadowUVW=lightCoord(world+.012*normal);
    depth=-(matView*vec4(world,1.)).z;gl_Position=mvp*vec4(vertexPosition,1.);}
"#;
const FS: &str = r#"
VARY vec3 rgb;VARY vec3 normal;VARY vec3 world;VARY vec3 shadowUVW;VARY float depth;VARY float flag;
uniform sampler2D texture0;uniform vec3 eye;uniform float silhouette;
const float invPi=.31830988618;
float shadowSample(vec2 off){vec2 rg=TEX(texture0,shadowUVW.xy+off/1024.).rg;return step(shadowUVW.z-.00025,rg.r+rg.g/255.);}
float visibility(){
  if(shadowUVW.x<0.||shadowUVW.x>1.||shadowUVW.y<0.||shadowUVW.y>1.||shadowUVW.z>1.)return 1.;
  // Match PCFShadowMap's outer 3x3 taps plus inner half-texel cross and corners.
  return (shadowSample(vec2(-1.,-1.))+shadowSample(vec2(0.,-1.))+shadowSample(vec2(1.,-1.))+
          shadowSample(vec2(-.5,-.5))+shadowSample(vec2(0.,-.5))+shadowSample(vec2(.5,-.5))+
          shadowSample(vec2(-1.,0.))+shadowSample(vec2(-.5,0.))+shadowSample(vec2(0.))+shadowSample(vec2(.5,0.))+shadowSample(vec2(1.,0.))+
          shadowSample(vec2(-.5,.5))+shadowSample(vec2(0.,.5))+shadowSample(vec2(.5,.5))+
          shadowSample(vec2(-1.,1.))+shadowSample(vec2(0.,1.))+shadowSample(vec2(1.,1.)))/17.;}
vec3 direct(vec3 l,vec3 irradiance,vec3 n,vec3 v,float rough){
    float nl=max(dot(n,l),0.); if(nl<=0.)return vec3(0.);
    vec3 h=normalize(l+v);float nv=max(dot(n,v),0.),nh=max(dot(n,h),0.),vh=max(dot(v,h),0.);
    float a2=rough*rough*rough*rough;
    float V=.5/max(nl*sqrt(a2+(1.-a2)*nv*nv)+nv*sqrt(a2+(1.-a2)*nl*nl),.000001);
    float d=(nh*nh*(a2-1.)+1.);float D=invPi*a2/(d*d);
    float F=.04+.96*exp2((-5.55473*vh-6.98316)*vh);
    return nl*irradiance*(rgb*invPi+vec3(F*V*D));}
vec3 toSrgb(vec3 c){return mix(12.92*c,1.055*pow(max(c,vec3(0.)),vec3(.41666))-.055,step(vec3(.0031308),c));}
void main(){vec3 c=rgb;
    if(silhouette>.5)c=vec3(.029557,.014444,.038204);
    else if(flag>.01){vec3 n=normalize(normal),v=normalize(eye-world);
        float rough=flag>.8&&flag<.96?.92:1.;
        c=rgb*invPi*1.48*mix(vec3(.462077,.597202,.672443),vec3(1.,.913099,.715694),.5+.5*n.y);
        c+=direct(keyDir,2.*vec3(1.,.730461,.445201)*visibility(),n,v,rough);
        c+=direct(normalize(vec3(5.,3.,-4.)),.65*vec3(.545724,.768151,1.),n,v,rough);
        if(flag<.4)c+=.4*vec3(1.,.603827,.056128);
    }
    float fog=1.-exp(-.000625*depth*depth);OUT=vec4(mix(toSrgb(c),vec3(203.,212.,211.)/255.,fog),1.);}
"#;
struct Program(rl::Material);
impl Program {
    fn load(v: &str, f: &str) -> Result<Self, String> {
        let es = unsafe { rl::rlGetVersion() } >= rl::rlGlVersion::RL_OPENGL_ES_20 as i32;
        let header = if es {
            "#version 100\nprecision highp float;\n"
        } else {
            "#version 330\n"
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
    depth: Program,
    map: rl::RenderTexture2D,
    eye: i32,
    silhouette: i32,
}
impl Lighting {
    pub fn new() -> Result<Self, String> {
        let lit = Program::load(VS, FS)?;
        let depth = Program::load(SHADOW_VS, SHADOW_FS)?;
        unsafe {
            let map = rl::LoadRenderTexture(SHADOW, SHADOW);
            if !rl::IsRenderTextureValid(map) {
                return Err("cannot allocate directional shadow framebuffer".into());
            }
            (*lit.0.maps).texture = map.texture;
            let eye = rl::GetShaderLocation(lit.0.shader, c"eye".as_ptr());
            let silhouette = rl::GetShaderLocation(lit.0.shader, c"silhouette".as_ptr());
            Ok(Self {
                lit,
                depth,
                map,
                eye,
                silhouette,
            })
        }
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
