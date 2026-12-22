import * as THREE from 'three';
import type { BadgeLight } from './object';

/** 星轨's own studio light, enamel, star sapphire and diamonds. Verbatim shaders from the design. */

// Soft-edged lamps drawn by formula, so reflections have no noise or jaggies.
const STUDIO = `varying vec3 vd;
float box(vec3 d,vec3 c,vec2 h,float s){c=normalize(c);float k=dot(d,c);if(k<.05)return 0.;vec3 x=normalize(cross(vec3(0.,1.,.001),c)),y=cross(c,x);vec2 q=abs(vec2(dot(d,x),dot(d,y))/k)-h;return (1.-smoothstep(-s,s,q.x))*(1.-smoothstep(-s,s,q.y));}
void main(){vec3 d=normalize(vd);vec3 c=mix(vec3(.10,.075,.055),vec3(.24,.20,.17),smoothstep(-.9,1.,d.y));
 c+=vec3(1.,.93,.82)*.62*box(d,vec3(-.10,.34,1.),vec2(.60,.30),.30);
 c+=vec3(1.,.95,.87)*4.2*box(d,vec3(-.45,1.,.62),vec2(.62,.26),.05);
 c+=vec3(1.,.90,.76)*6.0*box(d,vec3(1.,.28,.50),vec2(.16,.62),.05);
 c+=vec3(.74,.84,1.)*3.6*box(d,vec3(-1.,-.12,.42),vec2(.13,.55),.05);
 c+=vec3(1.,.74,.46)*2.6*box(d,vec3(.1,-1.,.55),vec2(.75,.14),.08);
 c+=vec3(1.,.95,.88)*5.0*box(d,vec3(.35,.8,-.8),vec2(.6,.25),.08);
 c+=vec3(1.,.86,.66)*5.0*box(d,vec3(-.9,-.1,-.75),vec2(.18,.6),.08);
 c+=vec3(1.,.90,.78)*4.0*box(d,vec3(.9,-.3,-.7),vec2(.14,.5),.08);
 gl_FragColor=vec4(c,1.);}`;

const WASH = `uniform float lR,lB,lH;varying vec2 lP;vec3 wash(vec3 c){float l=length(lP);return c*(.006+.994*smoothstep(lR,lR-.7,l)+lB*exp(-pow((l-lR+.35)/.22,2.)));}`;

const VERT = `uniform mat4 lM;varying vec2 lP,vu;varying vec3 vp,vn,vc;varying mat3 vm;void main(){vu=uv;vp=position;vn=normal;vm=mat3(modelMatrix);vc=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;vec4 w=modelMatrix*vec4(position,1.);lP=(lM*w).xy;gl_Position=projectionMatrix*viewMatrix*w;}`;

const HEAD = `precision highp float;uniform samplerCube env;uniform vec3 kd;varying vec2 vu;varying vec3 vp,vn,vc;varying mat3 vm;${WASH}
vec3 E(vec3 d,float l){vec3 w=normalize(vm*d);return textureLod(env,vec3(-w.x,w.yz),l).rgb;}
float F(float c,float f0){return f0+(1.-f0)*pow(1.-clamp(c,0.,1.),5.);}`;

const TAIL = `gl_FragColor=vec4(wash(col),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

// Translucent enamel: only the key light glints on the glaze; the view ray bends in and lands on the
// engraved floor, and light from below leaks through the grooves.
const ENAMEL = `uniform sampler2D tc,te,tn;void main(){vec3 n=normalize(vn),v=normalize(vp-vc);float nv=max(dot(n,-v),0.);vec3 d=refract(v,n,1./1.52);
 vec2 u=vu+d.xy/max(-d.z,.35)*.055/4.6;vec3 b=texture2D(tc,u).rgb,e=texture2D(te,u).rgb,t=texture2D(tn,u).xyz*2.-1.;
 vec3 m=normalize(n+vec3(t.xy,0.)),q=reflect(d,m);vec3 L=normalize(transpose(vm)*kd);
 vec3 col=b*(E(q,5.)*1.5+vec3(1.,.93,.82)*(2.6*pow(max(dot(q,L),0.),14.)+.35));
 col+=e*(.95+.7*pow(max(dot(-d,m),0.),6.));
 col*=.55+.45*nv;
 vec3 r=reflect(v,n);col+=vec3(1.,.95,.86)*pow(max(dot(r,L),0.),1400.)*2.5;${TAIL}`;

// Star sapphire: three sets of needles 60 degrees apart make a six-ray star that follows the light.
// The turn is halved so the star stays on the dome longer.
const STAR = `uniform vec2 dm;void main(){vec3 n=vp.z>.004?normalize(vec3(vp.xy/(dm.x*dm.x),vp.z/(dm.y*dm.y))):normalize(vn),v=normalize(vp-vc);float nv=max(dot(n,-v),0.);
 vec3 d=refract(v,n,1./1.77),L=normalize(transpose(vm)*normalize(vec3(kd.xy*.42,kd.z)));
 vec3 l=refract(-normalize(vec3(L.xy*.5,L.z)),n,1./1.77),ds=refract(normalize(vec3(v.xy*.5,v.z)),n,1./1.77);
 float tt=(vp.z+.34)/max(-d.z,.12);vec3 q=vp+d*tt;float rq=length(q.xy)/dm.x;
 vec3 T=exp(-vec3(4.7,4.0,2.0)*(tt*1.05+.12));
 vec3 g=E(reflect(d,vec3(-q.xy*.55,1.)/length(vec3(q.xy*.55,1.))),5.5);
 vec3 col=T*(g*.45+vec3(.55,.75,1.)*.95*exp(-rq*rq*1.5));
 float lit=max(dot(n,-normalize(vec3(L.xy+vec2(-.02,.12),.0))),0.);col+=vec3(.014,.034,.13)*pow(lit,1.6)*.8*nv;
 float hx=0.,ln=0.,s=0.;vec3 o=-ds-l;vec2 p2=(vp+d*.16).xy;
 for(int i=0;i<3;i++){float a=float(i)*1.0471976;vec2 k=vec2(cos(a),sin(a));float x=dot(o.xy,k);
  float fw=.0135;s+=1.05*exp(-x*x/(fw*fw))+.30*exp(-x*x/.0042);
  hx=max(hx,abs(dot(p2,vec2(-k.y,k.x))));ln+=sin(dot(p2,k)*210.)*exp(-x*x/.010);}
 float c2=dot(o.xy,o.xy);float arm=exp(-c2*2.6)*smoothstep(0.,.30,nv);
 vec3 sc=mix(vec3(.24,.42,.95),vec3(.80,.90,1.),exp(-c2*16.));
 col+=sc*(s*.36*arm*(.91+.09*sin(sqrt(c2)*150.))*(1.+.05*ln)+.20*exp(-c2/.006)+.05*exp(-c2/.12));
 col*=1.+.09*smoothstep(.75,1.,sin(hx*70.))*exp(-c2*2.);
 col*=mix(.34,1.,smoothstep(.0,.80,nv));
 vec3 r=reflect(v,n);vec3 R=E(r,3.4);col+=min(R,vec3(6.))*F(nv,.077)*.26+vec3(1.,.97,.92)*pow(max(dot(r,normalize(transpose(vm)*kd)),0.),900.)*1.2;${TAIL}`;

// Radial sparkle of the diamonds' pavilion facets.
const SPARKLE = `float spk(vec3 p,vec3 v){vec2 q=(p.xy+v.xy*.05)/.09;float a=atan(q.y,q.x),l=length(q);
 return (.95*pow(abs(cos(a*4.)),7.)*smoothstep(.12,.5,l)+.55*pow(abs(sin(a*8.)),5.)*smoothstep(.45,.9,l)+.75*exp(-l*l*14.))*(.55+.45*sin(a*3.+v.x*9.+v.y*7.));}
`;

/** Swaps environment and materials on a freshly built badge. Returns the undo. */
export function dressOrbit(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  grp: THREE.Group,
  light: BadgeLight,
  keyDir: THREE.Vector3,
): () => void {
  const studio = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(20, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader:
        'varying vec3 vd;void main(){vd=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: STUDIO,
    }),
  );
  studio.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(studio, 0, 0.1, 50);
  pmrem.dispose();
  scene.environment = env.texture;
  const cube = new THREE.WebGLCubeRenderTarget(512, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  new THREE.CubeCamera(0.1, 50, cube).update(renderer, studio);

  const made: THREE.Material[] = [];
  const shader = (fragment: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        env: { value: cube.texture },
        kd: { value: keyDir },
        lR: light.R,
        lB: light.band,
        lH: light.heart,
        lM: light.M,
        ...uniforms,
      },
      vertexShader: VERT,
      fragmentShader: HEAD + fragment,
    });
    made.push(m);
    return m;
  };

  grp.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial | THREE.ShaderMaterial;
    if (m instanceof THREE.ShaderMaterial) {
      if (!m.uniforms.pl) return;
      m.uniforms.ab.value.set(0.35, 0.22, 0.12);
      m.fragmentShader = m.fragmentShader
        .replace('void main(){', `${SPARKLE}void main(){`)
        .replace('const float N=2.0;', 'const float N=2.3;')
        .replace(
          'vec4(col*1.4*glow,1.)',
          'vec4((min(col,vec3(9.))*2.5+vec3(.90,.95,1.)*(.03+.22*pow(max(dot(normalize(vm*n),normalize(kd+vec3(.0,.0,.6))),0.),10.)+spk(vp,v)))*glow,1.)',
        );
    } else if (m.name === 'enamel') {
      const maps = [m.map, m.emissiveMap, m.normalMap];
      for (const t of maps) if (t) t.anisotropy = 8;
      o.material = shader(ENAMEL, { tc: { value: maps[0] }, te: { value: maps[1] }, tn: { value: maps[2] } });
    } else if (m.name === 'starcab') {
      o.material = shader(STAR, { dm: { value: new THREE.Vector2(0.72, 0.44) } });
    }
  });

  return () => {
    for (const m of made) m.dispose();
    env.dispose();
    cube.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
  };
}
