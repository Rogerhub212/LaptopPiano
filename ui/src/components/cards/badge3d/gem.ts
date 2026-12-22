import * as THREE from 'three';

export type GemKind = 'ruby' | 'emerald' | 'sapphire' | 'amethyst';

/** Uniform array size: a stone has at most this many differently facing facets. */
const MAX_PLANES = 84;

/** Absorption per colour channel. */
const ABSORB: Record<GemKind, [number, number, number]> = {
  ruby: [0.02, 2.9, 1.9],
  emerald: [2.7, 0.12, 1.35],
  sapphire: [2.5, 1.05, 0.04],
  amethyst: [0.42, 1.9, 0.16],
};

const VERTEX = `varying vec3 vp;varying vec3 vc;varying mat3 vm;void main(){vp=position;vm=mat3(modelMatrix);vc=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

const FRAGMENT = `precision highp float;uniform vec4 pl[${MAX_PLANES}];uniform int cnt;uniform samplerCube env;uniform vec3 ab,kd;uniform float fold,glow;varying vec3 vp;varying vec3 vc;varying mat3 vm;
 vec3 E(vec3 d,float l){vec3 w=normalize(vm*d);return min(textureLod(env,vec3(-w.x,w.yz),l).rgb,vec3(22.))+vec3(30.)*pow(max(dot(w,kd),0.),900.);}
 float F(float c,float n){float g=(n-1.)/(n+1.);g*=g;return g+(1.-g)*pow(1.-c,5.);}
 void main(){vec3 n=normalize(cross(dFdx(vp),dFdy(vp))),v=normalize(vp-vc);if(dot(n,v)>0.)n=-n;
  const float N=2.0;float f0=F(-dot(n,v),1.77);vec3 col=min(E(reflect(v,n),2.),vec3(3.))*f0*.6,d=refract(v,n,1./N),p=vp;float s=1.;
  if(fold>.5&&p.x<0.){s=-1.;p.x=-p.x;d.x=-d.x;}
  vec3 T=vec3(1.-f0);
  for(int b=0;b<6;b++){float t=1e3;vec3 m=vec3(0.,0.,1.);bool mir=false;
   for(int i=0;i<cnt;i++){float k=dot(pl[i].xyz,d);if(k>1e-4){float q=(pl[i].w-dot(pl[i].xyz,p))/k;if(q<t&&q>-1e-3){t=q;m=pl[i].xyz;}}}
   if(fold>.5&&d.x<-1e-4){float q=-p.x/d.x;if(q<t){t=q;mir=true;}}
   t=max(t,0.);p+=d*t;T*=exp(-ab*t);
   if(mir){d.x=-d.x;s=-s;p.x=1e-4;continue;}
   vec3 S=vec3(s,1.,1.);float c=dot(d,m);
   vec3 g=refract(d,-m,N);
   if(dot(g,g)>.01){float f=F(dot(g,m),N);vec3 r1=refract(d,-m,N-.03),b1=refract(d,-m,N+.04);if(dot(b1,b1)<.01)b1=g;
    col+=T*(1.-f)*vec3(E(r1*S,.5).r,E(g*S,.5).g,E(b1*S,.5).b);T*=f;}
   d=reflect(d,m);p-=m*1e-4;}
  col+=T*E(d*vec3(s,1.,1.),3.);
  gl_FragColor=vec4(col*1.4*glow,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`;

/**
 * Light bounces between the facets and leaves split into colours. Verbatim shader from the design.
 * `fold`: the stone is left-right symmetric, only its right half is traced.
 */
export function gemMaterial(
  geometry: THREE.BufferGeometry,
  kind: GemKind,
  fold: boolean,
  env: THREE.Texture,
  keyDir: THREE.Vector3,
): THREE.ShaderMaterial {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const at = flat.attributes.position;
  const planes: THREE.Vector4[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let radius = 0;
  for (let i = 0; i < at.count; i += 3) {
    a.fromBufferAttribute(at, i);
    b.fromBufferAttribute(at, i + 1);
    c.fromBufferAttribute(at, i + 2);
    radius = Math.max(radius, a.length());
    if (fold && a.x + b.x + c.x < 0) continue;
    const n = b.sub(a).cross(c.sub(a));
    if (n.length() < 1e-7) continue;
    n.normalize();
    const d = n.dot(a);
    if (!planes.some((q) => q.x * n.x + q.y * n.y + q.z * n.z > 0.9995 && Math.abs(q.w - d) < 0.004)) {
      planes.push(new THREE.Vector4(n.x, n.y, n.z, d));
    }
  }
  const count = planes.length;
  if (count > MAX_PLANES) throw new Error(`Gem has ${count} planes`);
  while (planes.length < MAX_PLANES) planes.push(new THREE.Vector4(0, 0, 1, 9));
  return new THREE.ShaderMaterial({
    uniforms: {
      pl: { value: planes },
      cnt: { value: count },
      env: { value: env },
      ab: { value: new THREE.Vector3(...ABSORB[kind]).divideScalar(radius) },
      fold: { value: fold ? 1 : 0 },
      glow: { value: 1 },
      kd: { value: keyDir },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
}
