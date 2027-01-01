import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { makeSound } from "./sound.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/**
 * Draws the whole dashboard into `host` and returns a function that removes it.
 * `menu` is the list of pages; `flat` opens the simple view; `fail` is called
 * if 3D cannot run here.
 */
export function startSpace(data, host, { menu, flat, fail }) {
  const D = structuredClone(data),
    $ = (s) => host.querySelector(s);
  host.innerHTML = `<canvas id="gl" role="img" aria-label="Your money as holograms floating in space. Each glowing bar is one payment, grouped by category and day." style="position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab"></canvas><div class="sr-only"><button id="play" type="button">Play</button><input id="slider" type="range" min="0" step="1" aria-label="Month"><p id="live" aria-live="polite"></p><i id="safe" style="padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) 0"></i></div>`;
  /* everything that must stop when the page is left */
  const off_ = new AbortController(),
    signal = off_.signal;
  let dead = false,
    raf = 0,
    cleanup = () => {};
  const listen = (o, t, f, opt) =>
    o.addEventListener(t, f, {
      ...(typeof opt === "boolean" ? { capture: opt } : opt),
      signal,
    });
  const dispose = () => {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(raf);
    off_.abort();
    try {
      cleanup();
    } catch (e) {
      console.error(e);
    }
    host.replaceChildren();
  };
  const die = (e) => {
    if (dead) return;
    dispose();
    fail(e);
  };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches,
    small = () => innerWidth < 760;
  const num = (v, d = 0) =>
      v.toLocaleString("en-MY", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      }),
    rm = (v, d) => "RM " + num(v, d);
  const SHORT = {
    "To be confirmed": "Unsorted",
    "Food (non-claimable)": "Food",
    "Food (claimable)": "Claimable",
    "Debt payments": "Debt",
    Subscriptions: "Subs",
    Healthcare: "Health",
    Entertainment: "Fun",
    Investments: "Invest",
  };
  const LONG = {
    ...SHORT,
    "Food (claimable)": "Food (claimable)",
    Subscriptions: "Subscriptions",
    Healthcare: "Healthcare",
    Entertainment: "Entertainment",
    Investments: "Investments",
    "Debt payments": "Debt payments",
  };
  const short = (c) => SHORT[c] ?? c,
    long = (c) => LONG[c] ?? c;
  const MN =
    "January February March April May June July August September October November December".split(
      " ",
    );
  const monthName = (m) => `${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
  const clean = (s) => {
    const w = s.match(/issued by (.+)$/i);
    s = (w ? w[1] : s)
      .replace(
        /\s+(AP\s+)?(KUALA LUMPUR|K LUMPUR|PETALING JAYA|SHAH ALAM|BANGSAR SOUTH|SUBANG JAYA)?\s*MY$/i,
        "",
      )
      .replace(/^(TRANSFER|PAYMENT|IBK FUND TFR) (FR|FROM|TO) A\/C\s*/i, "")
      .replace(/^DUITNOW (PAYMENT|QR\S*)\s*/i, "")
      .replace(/\s*MBB CT.*$/i, "")
      .replace(/\d{9,}/g, "")
      .replace(/\s*\*\s*/g, " ")
      .trim();
    return s || "Payment";
  };

  /* data */
  for (const m of Object.values(D.cells))
    for (const x of Object.values(m)) x.tx = [];
  for (const t of D.all) {
    t.m = t[0].slice(0, 7);
    if (t[5] === 0) D.cells[t.m]?.[t[4]]?.tx.push(t);
  }
  for (const m of Object.values(D.cells))
    for (const x of Object.values(m)) x.tx.sort((a, b) => b[1] - a[1]);
  const payee = (t) => {
    const k = (s) =>
        clean(s)
          .toUpperCase()
          .replace(/[^A-Z&]+/g, " ")
          .trim(),
      a = k(t[2].split("*")[0]);
    return a.length > 3 ? a : k(t[2]) || t[2];
  };
  const title = (t) => {
    const s = clean(t[2].split("*")[0]);
    return s.length > 3 && s !== "Payment" ? s : clean(t[2]);
  };
  const months = Object.keys(D.cells).sort(),
    tot = {};
  {
    const all = {};
    let g = 0;
    for (const m of months)
      for (const [c, x] of Object.entries(D.cells[m])) {
        all[c] = (all[c] ?? 0) + x.total;
        g += x.total;
      }
    for (const m of months)
      for (const c of Object.keys(D.cells[m]))
        if (c !== "Other" && all[c] < g * 0.003) {
          const x = D.cells[m][c],
            o = (D.cells[m]["Other"] ??= { total: 0, n: 0, tx: [] });
          o.total += x.total;
          o.n += x.n;
          o.tx.push(...x.tx);
          delete D.cells[m][c];
        }
  }
  for (const m of months)
    for (const [c, x] of Object.entries(D.cells[m]))
      tot[c] = (tot[c] ?? 0) + x.total;
  const lo = [],
    hi = [];
  Object.keys(tot)
    .sort((a, b) => tot[b] - tot[a])
    .forEach((c, i) => (i % 2 ? hi.unshift(c) : lo.push(c)));
  for (const m of months)
    for (const [c, x] of Object.entries(D.cells[m]))
      for (const t of x.tx) t.lane = c;
  const cols = [...lo, ...hi],
    NC = cols.length; // big spenders at both ends, valley in the middle
  const median = (a) => {
    const s = [...a].sort((x, y) => x - y),
      h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  };
  const usual = (mi, c) => {
    if (mi >= H) return null;
    const p = months
      .slice(Math.max(0, mi - 6), mi)
      .map((m) => D.cells[m][c]?.total ?? 0);
    return p.length < 3 ? null : median(p);
  };
  const over = (mi, c) => {
    if (mi >= H) return 0;
    const v = D.cells[months[mi]][c]?.total ?? 0,
      u = usual(mi, c);
    return c !== "To be confirmed" && u !== null && v > u * 1.3 && v - u > 200
      ? v - u
      : 0;
  };
  const spent = months.map((m) =>
      Object.values(D.cells[m]).reduce((s, x) => s + x.total, 0),
    ),
    maxSpent = Math.max(...spent, 1);
  const dayMonth = (d) => `${+d.slice(8)} ${MN[+d.slice(5, 7) - 1]}`;
  const coverage = (m) =>
    !D.cover || months.indexOf(m) >= H
      ? ""
      : m < D.cover.from
        ? `Cards only. Bank accounts start in ${monthName(D.cover.from)}.`
        : m > D.cover.to
          ? `Not complete. Bank statements stop at ${dayMonth(D.cover.upTo)}.`
          : "";
  const LAND = Math.max(
    0,
    D.cover ? months.indexOf(D.cover.to) : spent.findLastIndex((v) => v > 0),
  ); // the last month with everything in it
  const H = months.length,
    FUT = 24,
    FULL = D.cover
      ? months.filter((m) => m >= D.cover.from && m <= D.cover.to)
      : months.length > 1
        ? months.slice(-7, -1)
        : [...months],
    GREEN = "#39ff5e"; // FULL: months where every account is loaded
  for (let i = 0, [y, m] = months[H - 1].split("-").map(Number); i < FUT; i++) {
    if (++m > 12) {
      m = 1;
      y++;
    }
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    spent.push(0);
  }
  const sumIn = (m, f) =>
      D.all.reduce(
        (s, t) => s + (t[5] === 1 && t.m === m && f(t[2]) ? t[1] : 0),
        0,
      ),
    isPay = (d) => /GREENBUILDINGINDEX/i.test(d),
    isLoan = (d) => /\* ?Loan$/i.test(d);
  const typ = {},
    cuts = {},
    inPay = median(FULL.map((m) => sumIn(m, isPay))),
    inOther = median(FULL.map((m) => sumIn(m, (d) => !isPay(d) && !isLoan(d))));
  for (const c of cols)
    typ[c] = median(FULL.map((m) => D.cells[m][c]?.total ?? 0));
  let claimsOn = true;
  const FC = {};
  for (let i = H; i < months.length; i++) D.cells[months[i]] = FC;
  const outNow = () =>
    cols.reduce((s, c) => s + typ[c] * (1 - (cuts[c] ?? 0)), 0);

  /* colour ramp, shared by canvas and shaders */
  const STOPS = ["#ff2a3a", "#ff2b88", "#a63cff", "#3f62ff", "#1fdcff"].map(
    (h) => new THREE.Color(h),
  );
  const ramp = (t) => {
    const k = Math.min(0.9999, Math.max(0, t)) * 4,
      i = Math.floor(k);
    return STOPS[i].clone().lerp(STOPS[i + 1], k - i);
  };
  const css = (t) => {
    const c = ramp(t).lerp(new THREE.Color("#fff"), 0.28);
    return "#" + c.getHexString();
  };
  const tint = (c) => cols.indexOf(c) / Math.max(1, NC - 1);
  const GL = `vec3 ramp(float t){ t=clamp(t,0.,1.)*4.; vec3 a=vec3(1.,.023,.042),b=vec3(1.,.024,.246),c=vec3(.381,.045,1.),d=vec3(.050,.122,1.),e=vec3(.014,.716,1.);
  vec3 r=mix(a,b,clamp(t,0.,1.)); r=mix(r,c,clamp(t-1.,0.,1.)); r=mix(r,d,clamp(t-2.,0.,1.)); return mix(r,e,clamp(t-3.,0.,1.)); }`;
  const LANE = 35.04 / NC,
    laneX = (i) => (i - (NC - 1) / 2) * LANE,
    HALF = (NC * LANE) / 2,
    dayZ = (d) => -9.4 + (d - 1) * 0.62;

  (async () => {
    await Promise.all(
      [
        "500 40px 'Chakra Petch'",
        "700 40px 'Chakra Petch'",
        "400 40px 'Share Tech Mono'",
      ].map((f) => document.fonts.load(f).catch(() => {})),
    );
    if (dead) return;
    /* ---------- renderer and void ---------- */
    const canvas = $("#gl"),
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: "high-performance",
      });
    cleanup = () => {
      renderer.dispose();
      renderer.forceContextLoss();
    };
    listen(canvas, "webglcontextlost", (e) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
      const wait = () => {
        if (dead) return;
        if (document.hidden) return void setTimeout(wait, 1000);
        die(new Error("The graphics chip stopped and did not come back."));
      };
      setTimeout(wait, 5000);
    });
    listen(canvas, "webglcontextrestored", () => location.reload());
    const scene = new THREE.Scene(),
      FOV = 38,
      TAN = Math.tan((FOV * Math.PI) / 360),
      cam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 600),
      U = {
        uT: { value: 0 },
        uRip: {
          value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -99, 0)),
        },
      },
      V3 = THREE.Vector3;
    const RIP = `uniform vec4 uRip[4]; float rip(vec2 q){ float s=0.; for(int i=0;i<4;i++){ vec4 r=uRip[i]; float a=uT-r.z; if(a>0.&&a<4.){ float d=distance(q,r.xy)-a*7.5; s+=exp(-d*d*.55)*exp(-a*.85)*r.w; } } return s; }`;
    const back = new THREE.Scene(),
      backRT = new THREE.WebGLRenderTarget(4, 4, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
      });
    const add = (par, geo, u, vs, fs, order, opt = {}) => {
      const m = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: { ...U, ...u },
          vertexShader: vs,
          fragmentShader: fs,
          ...opt,
        }),
      );
      m.renderOrder = order;
      m.frustumCulled = false;
      par.add(m);
      return m;
    };
    add(
      scene,
      new THREE.PlaneGeometry(2, 2),
      { m: { value: backRT.texture } },
      `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,1.,1.);} `,
      `varying vec2 v; uniform sampler2D m; void main(){ gl_FragColor=vec4(texture2D(m,v).rgb,1.);} `,
      -20,
      { depthTest: false, transparent: false, blending: THREE.NoBlending },
    );
    add(
      back,
      new THREE.PlaneGeometry(2, 2),
      {},
      `varying vec2 v; void main(){ v=position.xy; gl_Position=vec4(position.xy,1.,1.);} `,
      `varying vec2 v; uniform float uT; void main(){ vec3 c=vec3(.0010,.0012,.0040); vec2 a=v-vec2(.55,.12),b=v-vec2(-.7,-.05); c+=vec3(.003,.018,.070)*exp(-dot(a,a)*1.7); c+=vec3(.030,.003,.045)*exp(-dot(b,b)*1.9); c+=vec3(.010,.008,.050)*exp(-abs(v.y-.05)*5.); float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453); gl_FragColor=vec4(c+(n-.5)*.0018,1.);} `,
      -20,
      { depthTest: false, transparent: false, blending: THREE.NoBlending },
    );

    /* two endless grids with packets racing along their lines */
    for (const [y, k] of [
      [-13, 1],
      [33, 0.45],
    ]) {
      const m = add(
        back,
        new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2),
        { uK: { value: k } },
        `varying vec3 w; varying float d; void main(){ w=(modelMatrix*vec4(position,1.)).xyz; vec4 q=viewMatrix*vec4(w,1.); d=-q.z; gl_Position=projectionMatrix*q;} `,
        `varying vec3 w; varying float d; uniform float uT,uK; ${GL} float h(float n){ return fract(sin(n*91.7)*4375.85);} float ln(float v,float t){ float f=abs(fract(v-.5)-.5),e=fwidth(v); return (1.-smoothstep(e*t*.5,e*t*1.5,f))*(1.-smoothstep(.1,.55,e));} 
  float pk(float a,float id,float s){ float q=fract(a*.011+uT*s*(.05+.09*h(id))*(h(id+3.)>.5?1.:-1.)+h(id+7.)); float dir=h(id+3.)>.5?q:1.-q; return pow(dir,26.)*step(.35,h(id+1.)); }
  void main(){ vec2 g=w.xz/6.5; float lx=ln(g.x,1.2),lz=ln(g.y,1.2); vec3 c=ramp(w.x/150.+.5); float p=ln(g.x,1.9)*pk(w.z,floor(g.x+.5),1.)+ln(g.y,1.9)*pk(w.x,floor(g.y+.5)+50.,1.); vec3 o=c*max(lx,lz)*.10+mix(c,vec3(1.),.12)*p*1.1; gl_FragColor=vec4(o*uK*exp(-max(d-30.,0.)*.018),1.);} `,
        -10,
        { side: THREE.DoubleSide },
      );
      m.position.y = y;
    }

    /* your real amounts, streaming */
    {
      const GLY = "0123456789.,RM-+",
        at = document.createElement("canvas");
      at.width = at.height = 512;
      const q = at.getContext("2d");
      q.font = '400 116px "Share Tech Mono"';
      q.textAlign = "center";
      q.textBaseline = "middle";
      q.fillStyle = "#fff";
      [...GLY].forEach((c, i) =>
        q.fillText(c, (i % 4) * 128 + 64, Math.floor(i / 4) * 128 + 68),
      );
      const amounts = months
        .slice(Math.max(0, H - 14), H)
        .flatMap((m) =>
          Object.values(D.cells[m]).flatMap((x) =>
            x.tx.map((t) => num(t[1], 2)),
          ),
        );
      let ai = 7;
      const next = () =>
        amounts[(ai = (ai * 31 + 17) % amounts.length)] ?? "0.00";
      const p = [],
        a = [],
        g = [];
      const R = (l, h) => l + Math.random() * (h - l);
      for (let s = 0; s < 120; s++) {
        const x = R(-95, 95),
          z = R(-85, -34),
          size = R(0.9, 1.9),
          sp = R(4, 13),
          ph = Math.random();
        let str = "";
        while (str.length < 26) str += next() + " ";
        [...str].forEach((c, k) => {
          const i = GLY.indexOf(c);
          if (i < 0) return;
          p.push(x, 0, z);
          a.push(0, sp, ph, size);
          g.push(i, k);
        });
      }
      for (let s = 0; s < 210; s++) {
        let x, y;
        do {
          x = R(-80, 80);
          y = R(-11, 32);
        } while (Math.abs(x) < 30 && y > -7 && y < 23);
        const size = R(0.5, 1.15),
          sp = R(5, 16),
          ph = Math.random();
        [...((s % 3 ? "" : "RM") + next())].forEach((c, k) => {
          const i = GLY.indexOf(c);
          if (i < 0) return;
          p.push(x, y, 0);
          a.push(1, sp, ph, size);
          g.push(i, k);
        });
      }
      const geo = new THREE.InstancedBufferGeometry(),
        b = new THREE.PlaneGeometry(1, 1);
      geo.index = b.index;
      geo.setAttribute("position", b.attributes.position);
      geo.setAttribute("uv", b.attributes.uv);
      geo.setAttribute(
        "iP",
        new THREE.InstancedBufferAttribute(new Float32Array(p), 3),
      );
      geo.setAttribute(
        "iA",
        new THREE.InstancedBufferAttribute(new Float32Array(a), 4),
      );
      geo.setAttribute(
        "iG",
        new THREE.InstancedBufferAttribute(new Float32Array(g), 2),
      );
      geo.instanceCount = g.length / 2;
      const tx = new THREE.CanvasTexture(at);
      tx.anisotropy = 4;
      add(
        back,
        geo,
        { uM: { value: tx } },
        `attribute vec3 iP; attribute vec4 iA; attribute vec2 iG; uniform float uT; varying vec2 vU; varying float vA,vX,vHd; void main(){ float s=iA.w; vec3 c=iP; if(iA.x<.5){ float H=78.; float y=mod(iA.z*H-uT*iA.y+iG.y*s*1.12,H); c.y=y-30.; vA=smoothstep(0.,14.,y)*(1.-smoothstep(56.,78.,y))*(1.-iG.y/30.)*.55; vHd=step(iG.y,.5); } else { float z=mod(iA.z*170.+uT*iA.y,170.); c.z=z-130.; c.x+=iG.y*s*.58; vA=smoothstep(0.,55.,z)*(1.-smoothstep(134.,158.,z))*.8; vHd=0.; }
    c.xy+=position.xy*s*1.25; vX=c.x; float i=iG.x; vU=(vec2(mod(i,4.),3.-floor(i/4.))+uv)/4.; gl_Position=projectionMatrix*viewMatrix*vec4(c,1.);} `,
        `uniform sampler2D uM; varying vec2 vU; varying float vA,vX,vHd; ${GL} void main(){ float m=texture2D(uM,vU).a; gl_FragColor=vec4(mix(ramp(vX/150.+.5),vec3(1.),.12+.7*vHd)*m*vA*.62,1.);} `,
        -8,
      );
    }
    /* dust */
    {
      const n = 900,
        p = new Float32Array(n * 3);
      for (let i = 0; i < n; i++)
        p.set(
          [
            (Math.random() - 0.5) * 170,
            Math.random() * 60 - 18,
            Math.random() * 170,
          ],
          i * 3,
        );
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(p, 3));
      const m = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: U,
          vertexShader: `uniform float uT; varying float a,x; void main(){ vec3 p=position; float z=mod(p.z+uT*1.6,170.); p.z=z-130.; x=p.x; a=smoothstep(0.,40.,z)*(1.-smoothstep(140.,165.,z)); vec4 q=viewMatrix*vec4(p,1.); gl_PointSize=min(5.,130./-q.z); gl_Position=projectionMatrix*q;} `,
          fragmentShader: `varying float a,x; ${GL} void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(mix(ramp(x/150.+.5),vec3(1.),.3)*a*(1.-smoothstep(.1,.5,d))*.7,1.);} `,
        }),
      );
      m.frustumCulled = false;
      m.renderOrder = -9;
      back.add(m);
    }

    /* ---------- hologram surfaces ---------- */
    const PX = 100;
    class Surface {
      constructor(w, h) {
        this.w = w;
        this.h = h;
        this.c = document.createElement("canvas");
        this.c.width = Math.round(w * PX);
        this.c.height = Math.round(h * PX);
        this.x = this.c.getContext("2d");
        this.t = new THREE.CanvasTexture(this.c);
        this.t.colorSpace = THREE.SRGBColorSpace;
        this.t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        this.t.minFilter = THREE.LinearMipmapLinearFilter;
        this.m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ map: this.t, transparent: true }),
        );
      }
      clear() {
        this.x.clearRect(0, 0, this.c.width, this.c.height);
      }
      text(
        s,
        x,
        y,
        size,
        col = "#eceaf8",
        align = "left",
        f = "c",
        wt = 500,
        max = 0,
      ) {
        const q = this.x;
        q.font =
          f === "m"
            ? `400 ${size * PX}px "Share Tech Mono"`
            : `${wt} ${size * PX}px "Chakra Petch"`;
        q.fillStyle = col;
        q.textAlign = align;
        q.textBaseline = "alphabetic";
        if (max) {
          let z = s;
          while (z.length > 3 && q.measureText(z).width > max * PX)
            z = z.slice(0, -1);
          if (z !== s) s = z.trimEnd() + "…";
        }
        q.fillText(s, x * PX, y * PX);
        return q.measureText(s).width / PX;
      }
      wrap(s, x, y, size, max, lh, col) {
        this.x.font = `500 ${size * PX}px "Chakra Petch"`;
        let l = "";
        for (const w of s.split(" ")) {
          if (this.x.measureText(l + w).width > max * PX) {
            this.text(l.trim(), x, y, size, col);
            y += lh;
            l = "";
          }
          l += w + " ";
        }
        this.text(l.trim(), x, y, size, col);
        return y + lh;
      }
      line(x0, y0, x1, y1, col, w = 0.03) {
        const q = this.x;
        q.strokeStyle = col;
        q.lineWidth = w * PX;
        q.beginPath();
        q.moveTo(x0 * PX, y0 * PX);
        q.lineTo(x1 * PX, y1 * PX);
        q.stroke();
      }
      box(x, y, w, h, r, fill, stroke, lw = 0.03) {
        const q = this.x;
        q.beginPath();
        q.roundRect(x * PX, y * PX, w * PX, h * PX, r * PX);
        if (fill) {
          q.fillStyle = fill;
          q.fill();
        }
        if (stroke) {
          q.strokeStyle = stroke;
          q.lineWidth = lw * PX;
          q.stroke();
        }
      }
      gauge(x, y, r, a = "rgba(130,150,255,.55)") {
        const q = this.x;
        q.strokeStyle = a;
        q.lineWidth = 0.035 * PX;
        q.beginPath();
        q.arc(x * PX, y * PX, r * PX, 0, 7);
        q.stroke();
        for (let i = 0; i < 72; i++) {
          const t = (i / 72) * Math.PI * 2,
            l = i % 6 ? 0.12 : 0.28;
          q.beginPath();
          q.moveTo((x + Math.cos(t) * r) * PX, (y + Math.sin(t) * r) * PX);
          q.lineTo(
            (x + Math.cos(t) * (r + l)) * PX,
            (y + Math.sin(t) * (r + l)) * PX,
          );
          q.stroke();
        }
      }
      done() {
        this.t.needsUpdate = true;
      }
    }
    const MUT = "#a5a9cf",
      DIM = "rgba(120,135,230,.28)";

    Surface.prototype.glass = function () {
      const q = this.x,
        w = this.w,
        h = this.h,
        g = q.createLinearGradient(0, 0, w * PX, h * PX);
      g.addColorStop(0, "rgba(14,11,40,.86)");
      g.addColorStop(1, "rgba(5,12,34,.86)");
      this.clear();
      this.box(
        0.06,
        0.06,
        w - 0.12,
        h - 0.12,
        0.6,
        g,
        "rgba(112,132,255,.6)",
        0.045,
      );
      for (let y = 0.3; y < h; y += 0.22)
        this.line(0.3, y, w - 0.3, y, "rgba(120,140,255,.022)", 0.05);
    };
    Surface.prototype.glassSolid = function () {
      this.box(
        0.06,
        0.06,
        this.w - 0.12,
        this.h - 0.12,
        0.6,
        "rgba(8,9,32,.95)",
      );
    };
    const holder = [];
    class Panel {
      constructor(w, h) {
        this.w = w;
        this.h = h;
        this.g = new THREE.Group();
        this.i = new THREE.Group();
        this.g.add(this.i);
        this.s = new Surface(w, h);
        this.s.m.renderOrder = 1;
        this.s.m.material.depthWrite = true;
        this.s.m.material.alphaTest = 0.05;
        this.i.add(this.s.m);
        scene.add(this.g);
        holder.push(this);
      }
      x(cx) {
        return cx - this.w / 2;
      }
      y(cy) {
        return this.h / 2 - cy;
      }
    }
    const pMonth = new Panel(25.4, 11.2),
      pTrend = new Panel(25.4, 6.6),
      pList = new Panel(12.8, 18.4),
      pBal = new Panel(13.4, 18.4);
    const ringMat = (col, k = 1) =>
      new THREE.ShaderMaterial({
        uniforms: { uT: U.uT, c: { value: col }, k: { value: k } },
        vertexShader: `varying vec3 n; void main(){ n=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} `,
        fragmentShader: `uniform vec3 c; uniform float k,uT; varying vec3 n; void main(){ gl_FragColor=vec4(c*(abs(n.z)>.5?.60:1.25)*(1.+.045*sin(uT*.8))*k,1.);} `,
      });
    const softGlow = (g, R, r0, arcs) => {
      const n = 14,
        A = new Float32Array(n).fill(-9),
        Cc = Array.from({ length: n }, () => new V3());
      arcs.slice(0, n).forEach((q, i) => {
        A[i] = q.to;
        const k = q.k ?? 1;
        Cc[i].set(q.col.r * k, q.col.g * k, q.col.b * k);
      });
      const m = add(
        g,
        new THREE.PlaneGeometry(R * 3.4, R * 3.4),
        { uA: { value: A }, uC: { value: Cc } },
        `varying vec2 v; void main(){ v=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} `,
        `uniform float uT,uA[${n}]; uniform vec3 uC[${n}]; varying vec2 v; void main(){ float d=length(v),a=atan(v.y,v.x); if(a>1.5708) a-=6.28318; vec3 c=uC[0]; for(int i=0;i<${n - 1};i++) if(uA[i]>-8.&&uA[i+1]>-8.) c=mix(c,uC[i+1],smoothstep(uA[i]+.16,uA[i]-.16,a)); c=mix(c,uC[0],(1.-smoothstep(-4.7124,-4.55,a))*.5); float o=d>${R.toFixed(2)}?d-${R.toFixed(2)}:max(${r0.toFixed(2)}-d,0.); float e=exp(-o*${(5.5 / R).toFixed(3)})*smoothstep(${(R * 1.7).toFixed(2)},${(R * 1.2).toFixed(2)},d); gl_FragColor=vec4(c*e*.13*(1.+.07*sin(uT*.8)),1.);} `,
        2,
      );
      m.position.z = -0.22;
    };
    function ring(par, x, y, R, r, segs, depth = 0.55) {
      const g = new THREE.Group();
      g.position.set(x, y, 0.32);
      par.add(g);
      let a = Math.PI / 2;
      const sum = segs.reduce((s, q) => s + q.v, 0) || 1;
      g.arcs = [];
      for (const q of segs) {
        const w = (q.v / sum) * Math.PI * 2,
          gap = Math.min(0.022, w * 0.2),
          a0 = a - gap,
          a1 = a - w + gap;
        const s = new THREE.Shape();
        s.absarc(0, 0, R, a0, a1, true);
        s.absarc(0, 0, r, a1, a0, false);
        const m = new THREE.Mesh(
          new THREE.ExtrudeGeometry(s, {
            depth: q.lift ? depth * 1.9 : depth,
            bevelEnabled: false,
            curveSegments: Math.max(3, Math.ceil(w * 14)),
          }),
          ringMat(q.col, q.k ?? 1),
        );
        g.add(m);
        g.arcs.push({ ...q, from: a, to: a - w });
        a -= w;
      }
      softGlow(g, R, r, g.arcs);
      return g;
    }
    const drop = (g) => {
      if (!g) return;
      g.parent.remove(g);
      g.children.forEach((m) => {
        m.geometry.dispose();
        m.material.dispose();
      });
    };

    const table = new THREE.Group(),
      deckG = new THREE.Group(),
      deckIn = new THREE.Group();
    scene.add(table, deckG);
    deckG.add(deckIn);
    deckIn.position.set(0, 2.1, -11.6);
    const TX = HALF + 1.2;

    /* the floating table: only light */
    {
      const s = new THREE.Shape(),
        r = 1.6,
        a = -10.9,
        b = 10.7;
      s.moveTo(-TX + r, a);
      s.lineTo(TX - r, a);
      s.quadraticCurveTo(TX, a, TX, a + r);
      s.lineTo(TX, b - r);
      s.quadraticCurveTo(TX, b, TX - r, b);
      s.lineTo(-TX + r, b);
      s.quadraticCurveTo(-TX, b, -TX, b - r);
      s.lineTo(-TX, a + r);
      s.quadraticCurveTo(-TX, a, -TX + r, a);
      const f = new THREE.Mesh(
        new THREE.ShapeGeometry(s, 12).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: "#04061a",
          transparent: true,
          opacity: 0.6,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      f.renderOrder = 0;
      f.scale.z = -1;
      table.add(f);
      const pts = s
          .getSpacedPoints(300)
          .slice(0, -1)
          .map((p) => new V3(p.x, 0, p.y)),
        c = new THREE.CatmullRomCurve3(pts, true);
      add(
        table,
        new THREE.TubeGeometry(c, 600, 0.05, 5, true),
        {},
        `varying float x; varying vec2 u; void main(){ x=position.x; u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} `,
        `varying float x; varying vec2 u; uniform float uT; ${GL} void main(){ float q=pow(fract(u.x*3.-uT*.12),18.); gl_FragColor=vec4(ramp(x/${(TX * 2).toFixed(1)}+.5)*(1.+q*2.5)+q*.5,1.);} `,
        2,
      );
    }

    /* money leaving: one conduit per category, brighter and thicker when more went out */
    const pipe = (pts, col, dir) => {
      const m = add(
        table,
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(pts.map((p) => new V3(...p))),
          150,
          0.01,
          6,
        ),
        { c: { value: col }, uW: { value: 0 }, uD: { value: dir } },
        `uniform float uW; varying float u; void main(){ u=uv.x; gl_Position=projectionMatrix*modelViewMatrix*vec4(position+normal*uW*(1.+u*2.5),1.);} `,
        `uniform float uT,uD,uW; uniform vec3 c; varying float u; void main(){ float f=fract(u*11.-uT*.42*uD); float d=uD>0.?f:1.-f; float p=pow(d,7.); gl_FragColor=vec4((c*(.16+p*1.5)+p*p*.5)*(1.-smoothstep(.45,1.,u))*smoothstep(.0,.02,uW),1.);} `,
        -4,
      );
      m.w = 0;
      return m;
    };
    const pipes = cols.map((c, i) => {
      const x = laneX(i);
      return pipe(
        [
          [x, 0, -10.8],
          [x * 1.05, -0.6, -15],
          [x * 1.4 + (i % 2 ? 2 : -2), -6.5, -27],
          [x * 2.6, -9, -52],
          [x * 5, -3 + (i % 3) * 5, -110],
        ],
        ramp(tint(c)),
        1,
      );
    });
    const pipeIn = pipe(
      [
        [-TX, 0, 2],
        [-TX - 6, 0.5, 3],
        [-TX - 16, 5, -6],
        [-TX - 34, 15, -40],
        [-70, 24, -110],
      ],
      new THREE.Color(0.03, 1, 0.13),
      -1,
    );

    const box1 = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const holoV = `attribute vec4 iA; attribute vec4 iB; varying vec3 vL,vN; varying vec4 vB; varying vec3 vS,vG; void main(){ vG=iA.xyz; vec3 s=vec3(iB.y,max(iA.w,.001),iB.y); vL=position*s; vN=normal; vS=s; vB=iB; gl_Position=projectionMatrix*modelViewMatrix*vec4(vL+iA.xyz,1.);} `;
    const holoF = `uniform float uT,uMode; varying vec3 vL,vN; varying vec4 vB; varying vec3 vS,vG; ${GL} ${RIP} void main(){ if(vS.y<.015) discard; bool gh=vB.w<-.5; vec3 c=vB.x>1.5?vec3(.03,1.,.13):mix(ramp(vB.x),vec3(1.),max(vB.w,0.)*.35); float u=abs(vN.x)>.5?vL.z:vL.x; float sd=1.-abs(vN.y); float px=max(fwidth(u),fwidth(vL.y)); float lw=max(.022,px*.8);
  float e=(1.-smoothstep(lw*.5,lw*1.7,vS.x*.5-abs(u)))*sd; float t=(1.-smoothstep(lw,lw*2.,vS.y-vL.y))*sd; float f=vL.y/vS.y; float scan=.75+.25*smoothstep(.25,.5,abs(fract(vL.y*3.2-uT*.35)-.5)*1.);
  vec3 o=c*(.10+.30*f*f)*sd*scan+c*e*.5+c*t*1.3+c*(1.-sd)*step(.5,vN.y)*1.1; float d=max(abs(vL.x),abs(vL.z))/(vS.x*.5); o+=c*(1.-sd)*step(.5,vN.y)*smoothstep(.7,1.,d); float amp=clamp(vS.y/7.,0.,1.),id=fract(sin(dot(vG.xz,vec2(12.98,78.23)))*4375.5); float ph=uMode>.5&&uMode<1.5?uT*.42-vG.x*.10:uT*(.26+.26*amp)+id; float by=fract(ph)*1.45,d2=by-f; float tail=step(0.,d2)*exp(-d2*4.2),head=exp(-d2*d2*170.); float cap=step(1.,by)*exp(-(by-1.)*8.); float sz=.45+.55*smoothstep(.15,1.4,vS.y); vec3 hot=mix(c,vec3(1.),.14),wh=mix(c,vec3(1.),.42);
  o+=sz*(hot*sd*tail*(.62+.5*amp)+hot*e*tail*1.3+wh*sd*head*(.75+.5*amp)); o+=sz*wh*((1.-sd)*step(.5,vN.y)+t)*cap*(1.2+.8*amp);
  float w; if(uMode<.5) w=rip(vG.xz)*(.55+.45*f); else if(uMode>1.5) w=0.; else w=0.; o+=hot*(sd*.42+(1.-sd)*.9+e*.8)*w; o*=.93+.07*sin(uT*1.7+id*6.28); if(gh){ float dsh=step(.42,fract(vL.y*2.6-uT*.5)); o=c*(e*.95+t*1.2+(1.-sd)*step(.5,vN.y)*(.25+.6*smoothstep(.6,1.,d)))+c*sd*(.05+.16*dsh)+hot*sd*tail*.5; } gl_FragColor=vec4(o*vB.z,1.);} `;
    const holo = (n, par, mode = 0) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = box1.index;
      g.setAttribute("position", box1.attributes.position);
      g.setAttribute("normal", box1.attributes.normal);
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
        b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      b.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute("iA", a);
      g.setAttribute("iB", b);
      g.instanceCount = n;
      const m = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: { ...U, uMode: { value: mode } },
          vertexShader: holoV,
          fragmentShader: holoF,
        }),
      );
      m.frustumCulled = false;
      m.renderOrder = 3;
      par.add(m);
      return { a, b, m };
    };

    const MB = { x0: pTrend.x(1.2), w: 23, y: pTrend.y(5.35), h: 3.5 },
      mbStep = MB.w / months.length,
      mb = holo(months.length, pTrend.i, 1),
      mbH = months.map(() => 0);
    /* a current runs under the months and fires each bar as it passes; sparks leave the tops */
    {
      const m = add(
        pTrend.i,
        new THREE.PlaneGeometry(MB.w, 0.7),
        {},
        `varying vec2 v; varying float x; void main(){ v=uv; vec4 q=vec4(position,1.); x=position.x+${(MB.x0 + MB.w / 2).toFixed(3)}; gl_Position=projectionMatrix*modelViewMatrix*q;} `,
        `varying vec2 v; varying float x; uniform float uT; ${GL} void main(){ float p=fract(uT*.42-x*.10); float y=abs(v.y-.5)*.7; float k=exp(-p*7.)*(1.-smoothstep(.985,1.,p)); vec3 c=mix(ramp((x+12.)/24.),vec3(1.),.25*k); gl_FragColor=vec4(c*(exp(-y*38.)*(.22+1.5*k)+exp(-y*9.)*.35*k),1.);} `,
        4,
      );
      m.position.set(MB.x0 + MB.w / 2, MB.y, 0.5);
    }
    const top = maxSpent;
    {
      const n = months.length * 4,
        A = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const m = i % months.length;
        A.set(
          [
            MB.x0 + (m + 0.5) * mbStep,
            MB.y + (spent[m] / top) * MB.h,
            Math.random(),
            spent[m] / top,
          ],
          i * 4,
        );
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(n * 3), 3),
      );
      g.setAttribute("iS", new THREE.BufferAttribute(A, 4));
      const q = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: U,
          vertexShader: `attribute vec4 iS; uniform float uT; varying float a,x; void main(){ float l=(fract(uT*.42-iS.x*.10)*1.45-1.)/.45; x=iS.x; a=step(0.,l)*(1.-l)*(.4+.6*iS.w); l=max(l,0.); vec3 p=vec3(iS.x+(iS.z-.5)*(.3+l*.7),iS.y+l*(.5+1.3*fract(iS.z*7.))*(.5+iS.w),.5+fract(iS.z*13.)*l); vec4 q=modelViewMatrix*vec4(p,1.); gl_PointSize=clamp(170./-q.z,2.,9.); gl_Position=projectionMatrix*q;} `,
          fragmentShader: `varying float a,x; ${GL} void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(mix(ramp((x+12.)/24.),vec3(1.),.4)*a*(1.-smoothstep(.05,.5,d))*1.6,1.);} `,
        }),
      );
      q.frustumCulled = false;
      q.renderOrder = 5;
      pTrend.i.add(q);
    }
    /* payments on the table */
    const pay = months.map((m) => {
      const out = [];
      cols.forEach((c, ci) => {
        const by = {};
        (D.cells[m][c]?.tx ?? []).forEach((t) =>
          (by[+t[0].slice(8)] ??= []).push(t),
        );
        for (const [d, l] of Object.entries(by)) {
          const gap = Math.min(0.54, (LANE * 0.86) / l.length);
          l.forEach((t, k) =>
            out.push({
              c,
              ci,
              t,
              x: laneX(ci) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * gap,
              z: dayZ(+d),
              h: Math.max(0.16, Math.sqrt(t[1]) * 0.15),
            }),
          );
        }
      });
      return out;
    });
    const GB = [];
    cols.forEach((c, ci) => {
      if (typ[c] > 0)
        for (const d of [4, 12, 20, 28])
          GB.push({
            c,
            ci,
            t: { ghost: true, c },
            x: laneX(ci),
            z: dayZ(d),
            h: 0,
            ghost: true,
          });
    });
    function plan() {
      const o = outNow(),
        inn = inPay + (claimsOn ? inOther : 0);
      for (const c of cols)
        if (typ[c] > 0)
          FC[c] = { total: typ[c] * (1 - (cuts[c] ?? 0)), n: 0, tx: [] };
      for (const q of GB) {
        q.wk = FC[q.c].total / 4;
        q.h = Math.max(0.16, Math.sqrt(q.wk) * 0.15);
      }
      for (let i = H; i < months.length; i++) {
        spent[i] = o;
        pay[i] = GB;
        D.income[months[i]] = inn;
      }
    }
    plan();
    const NP = Math.max(...pay.map((p) => p.length)),
      pb = holo(NP, table),
      slot = Array.from({ length: NP }, () => ({
        x: 0,
        z: 0,
        h: 0,
        l: 0,
        p: 0,
      }));

    /* glowing terrain under the payments */
    const TWx = 110,
      TWz = 60,
      tg = new THREE.PlaneGeometry(HALF * 2 + 1.6, 20.6, TWx, TWz).rotateX(
        -Math.PI / 2,
      ),
      tCur = new Float32Array(tg.attributes.position.count),
      tGoal = new Float32Array(tCur.length);
    tg.setAttribute(
      "ht",
      new THREE.BufferAttribute(tCur, 1).setUsage(THREE.DynamicDrawUsage),
    );
    {
      const m = new THREE.Mesh(
        tg,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: U,
          vertexShader: `uniform float uT; attribute float ht; varying float h,rp; varying vec3 p; ${RIP} void main(){ h=ht; p=position; rp=rip(p.xz); p.y+=ht+rp*.32*(.25+min(ht,1.)); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);} `,
          fragmentShader: `varying float h,rp; varying vec3 p; uniform float uT; ${GL} float ln(float v,float w){ float f=abs(fract(v-.5)-.5); float d=fwidth(v); return 1.-smoothstep(d*w*.5,d*w*1.4,f);} void main(){ vec3 c=ramp((p.x+${HALF.toFixed(2)})/${(HALF * 2).toFixed(2)}); float k=smoothstep(.0,.25,h); float con=ln(h*4.5+uT*.32,1.1)*k; float beat=.82+.18*sin(uT*1.7-h*2.4); float g=max(ln(p.x/${LANE.toFixed(3)}+${NC % 2 ? "0.5" : "0.0"},1.),ln((p.z+9.7)/4.34,1.)); float pulse=exp(-pow((fract(uT*.09)*24.-12.-p.z)*1.1,2.)); 
      vec2 b=vec2(${(HALF + 0.8).toFixed(2)},10.3)-abs(p.xz); float ed=smoothstep(0.,1.2,min(b.x,b.y)); gl_FragColor=vec4((c*(con*.52*beat+g*.10+.03*k+h*.06*beat+pulse*(.03+con*.5))+mix(c,vec3(1.),.3)*rp*(.10+g*.9+con*1.1))*ed,1.);} `,
        }),
      );
      m.position.set(0, 0.06, 0.2);
      m.renderOrder = 2;
      table.add(m);
    }

    const DW = HALF * 2 + 5.6,
      DZ = 7.6,
      deck = new Surface(DW, DZ);
    deck.m.rotation.x = -Math.PI / 2;
    deck.m.position.set(0, -2.1, 11.6 + DZ / 2);
    deckIn.add(deck.m);
    const TR = { x0: -13.6, x1: 12.7, z: 17.25 },
      trX = (i) => TR.x0 + ((TR.x1 - TR.x0) * i) / (months.length - 1),
      dx = (x) => x + DW / 2,
      dz = (z) => z - 11.6;
    const puck = (r, h, t) => {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, h, 48),
        new THREE.ShaderMaterial({
          uniforms: { ...U, c: { value: ramp(t) }, k: { value: 1 } },
          vertexShader: `varying vec3 n,p; void main(){ n=normal; p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} `,
          fragmentShader: `uniform vec3 c; uniform float k; varying vec3 n,p; void main(){ float q=length(p.xz)/${r.toFixed(2)}; float top=step(.5,n.y); vec3 o=c*mix(1.5,.5+.9*smoothstep(.8,.93,q),top); gl_FragColor=vec4(o*k,1.);} `,
        }),
      );
      m.position.y = -2.1 + h / 2;
      deckIn.add(m);
      return m;
    };
    const knob = puck(0.95, 0.5, 0.25);
    knob.position.z = TR.z;
    const bPlay = puck(1.15, 0.45, 0.1),
      bBack = puck(0.72, 0.35, 0.55),
      bNext = puck(0.72, 0.35, 0.95);
    bPlay.position.x = -18.2;
    bBack.position.x = -15.5;
    bNext.position.x = 14.4;
    const bNew = puck(0.72, 0.35, 0.3),
      bSnd = puck(0.72, 0.35, 0.62);
    bNew.position.x = 16.6;
    bSnd.position.x = 18.8;
    [bPlay, bBack, bNext, bNew, bSnd].forEach((b) => (b.position.z = TR.z));
    const icon = (par, pts, y) => {
      const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(...p))),
        m = new THREE.Mesh(
          new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: "#fff" }),
        );
      m.position.y = y;
      par.add(m);
      return m;
    };
    const iPlay = icon(
        bPlay,
        [
          [-0.32, -0.46],
          [0.5, 0],
          [-0.32, 0.46],
        ],
        0.24,
      ),
      iStop = icon(
        bPlay,
        [
          [-0.36, -0.36],
          [0.36, -0.36],
          [0.36, 0.36],
          [-0.36, 0.36],
        ],
        0.24,
      );
    iStop.visible = false;
    icon(
      bBack,
      [
        [0.2, -0.3],
        [-0.32, 0],
        [0.2, 0.3],
      ],
      0.19,
    );
    icon(
      bNext,
      [
        [-0.2, -0.3],
        [0.32, 0],
        [-0.2, 0.3],
      ],
      0.19,
    );
    icon(
      bNew,
      Array.from({ length: 8 }, (_, i) => [
        Math.cos((i * Math.PI) / 4) * (i % 2 ? 0.13 : 0.46),
        Math.sin((i * Math.PI) / 4) * (i % 2 ? 0.13 : 0.46),
      ]),
      0.19,
    );
    icon(
      bSnd,
      [
        [-0.4, -0.14],
        [-0.2, -0.14],
        [0.06, -0.36],
        [0.06, 0.36],
        [-0.2, 0.14],
        [-0.4, 0.14],
      ],
      0.19,
    );
    const iOn = icon(
        bSnd,
        [
          [0.2, -0.26],
          [0.32, -0.32],
          [0.46, 0],
          [0.32, 0.32],
          [0.2, 0.26],
          [0.31, 0],
        ],
        0.19,
      ),
      iOff = icon(
        bSnd,
        [
          [0.16, -0.24],
          [0.24, -0.3],
          [0.5, 0.24],
          [0.42, 0.3],
        ],
        0.19,
      );
    const gems = cols.map((c, i) => {
      const m = new THREE.Mesh(
        i % 3 === 0
          ? new THREE.BoxGeometry(1, 1, 1)
          : i % 3 === 1
            ? new THREE.OctahedronGeometry(0.75)
            : new THREE.CylinderGeometry(0.6, 0.6, 0.9, 6),
        new THREE.ShaderMaterial({
          uniforms: { c: { value: ramp(tint(c)) }, k: { value: 1 } },
          vertexShader: `varying vec3 n,v; void main(){ n=normalize(normalMatrix*normal); vec4 q=modelViewMatrix*vec4(position,1.); v=normalize(-q.xyz); gl_Position=projectionMatrix*q;} `,
          fragmentShader: `uniform vec3 c; uniform float k; varying vec3 n,v; void main(){ vec3 m=normalize(cross(dFdx(v),dFdy(v))); float f=abs(dot(normalize(n),v)); gl_FragColor=vec4(c*(.35+1.1*pow(1.-f,1.4)+.45*max(n.y,0.))*k,1.);} `,
        }),
      );
      m.position.set(laneX(i), -1.2, 12.35);
      m.s = 0;
      m.g = 0.4;
      deckIn.add(m);
      return m;
    });

    /* sparks thrown off the payments; bigger payments throw more */
    const NS = 340,
      spG = new THREE.BufferGeometry(),
      spA = new THREE.BufferAttribute(new Float32Array(NS * 4), 4);
    spG.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(NS * 3), 3),
    );
    spG.setAttribute("iS", spA);
    {
      const m = new THREE.Points(
        spG,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: { ...U, uUp: { value: 0 } },
          vertexShader: `attribute vec4 iS; uniform float uT; varying float a,x; void main(){ float sd=iS.w,l=fract(uT*(.22+.3*fract(sd*7.))+sd); vec3 p=vec3(iS.x,iS.y+l*(1.2+iS.y*.55),iS.z); p.x+=sin(uT*1.3+sd*40.)*.35*l+(fract(sd*13.)-.5)*.4; p.z+=cos(uT*1.1+sd*55.)*.35*l+(fract(sd*29.)-.5)*.4; x=iS.x; a=(1.-l)*smoothstep(0.,.08,l)*step(.01,iS.y); vec4 q=modelViewMatrix*vec4(p,1.); gl_PointSize=clamp(230./-q.z,2.,10.); gl_Position=projectionMatrix*q;} `,
          fragmentShader: `varying float a,x; ${GL} void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(mix(ramp(x/${(HALF * 2).toFixed(2)}+.5),vec3(1.),.35)*a*(1.-smoothstep(.05,.5,d))*1.5,1.);} `,
        }),
      );
      m.frustumCulled = false;
      m.renderOrder = 4;
      table.add(m);
    }
    const live = () => (cat ? pay[sel].filter((q) => q.c === cat) : pay[sel]);
    const weighted = (P) => {
      let s = 0;
      for (const q of P) s += q.h;
      let v = Math.random() * s;
      for (const q of P) if ((v -= q.h) <= 0) return q;
      return P[0];
    };
    function setSparks() {
      const P = live();
      for (let i = 0; i < NS; i++) {
        const q = weighted(P) ?? { x: 0, h: -999, z: 0 }; // nothing paid yet: keep them out of sight
        spA.setXYZW(i, q.x, q.h, q.z, Math.random());
      }
      spA.needsUpdate = true;
    }
    let ripI = 0,
      ripNext = 0;
    const ripple = (x, z, s) => {
      if (!calm) U.uRip.value[ripI++ % 4].set(x, z, U.uT.value, s);
    };
    const halo = (par, r, t) => {
      const m = add(
        par,
        new THREE.PlaneGeometry(r * 5, r * 5).rotateX(-Math.PI / 2),
        { c: { value: ramp(t) } },
        `varying vec2 v; void main(){ v=(uv-.5)*5.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} `,
        `varying vec2 v; uniform float uT; uniform vec3 c; void main(){ float d=length(v),o=0.; for(int i=0;i<2;i++){ float l=fract(uT*.42+float(i)*.5); float e=(d-1.-l*1.4)*9.; o+=exp(-e*e)*(1.-l)*(1.-l); } gl_FragColor=vec4(c*o*1.1*step(1.,d),1.);} `,
        3,
      );
      m.position.y = 0.02;
      return m;
    };
    halo(knob, 0.95, 0.25);
    halo(bPlay, 1.15, 0.1);

    /* ---------- drawing ---------- */
    let sel = 0,
      cat = null,
      hov = null,
      donut = null,
      balRing = null;
    const future = () => sel >= H;
    const DON = { x: 20.1, y: 5.6, R: 3.7 };
    function drawBal() {
      const s = pBal.s;
      s.glass();
      s.text("Total balance", 1, 1.75, 0.76, MUT);
      s.text(rm(D.balance, 2), 1, 3.45, 1.45, "#e4e6f8", "left", "m");
      s.wrap(
        `Across ${D.accounts} accounts.${D.cover ? ` Latest bank entry is ${dayMonth(D.cover.last)}.` : ""}`,
        1,
        4.55,
        0.66,
        11.4,
        0.86,
        MUT,
      );
      s.line(1, 6.2, 12.4, 6.2, DIM);
      const pos = D.list.filter((a) => a[1] > 0),
        top = pos.slice(0, 4),
        rows = [
          ...top,
          ["The rest", pos.slice(4).reduce((q, a) => q + a[1], 0)],
        ],
        T = [0, 0.27, 0.5, 0.74, 1];
      s.text("Where it sits", 1, 7.35, 0.78, "#e4e6f8", "left", "c", 700);
      s.gauge(3.1, 10.3, 2.2);
      balRing = ring(
        pBal.i,
        pBal.x(3.1),
        pBal.y(10.3),
        2,
        1.2,
        rows.map((r, i) => ({ v: r[1], col: ramp(T[i]) })),
      );
      rows.forEach((r, i) => {
        const y = 8.55 + i * 1.02;
        s.box(5.85, y - 0.45, 0.34, 0.34, 0.05, css(T[i]));
        s.text(
          r[0]
            .replace("Maybank Islamic Savings-i", "MIB Savings-i")
            .replace("Maybank Islamic Premier", "MIB Premier")
            .replace("Maybank", "MBB"),
          6.4,
          y - 0.08,
          0.58,
          MUT,
          "left",
          "c",
          500,
          3.9,
        );
        s.text(num(r[1]), 12.5, y - 0.08, 0.64, "#e4e6f8", "right", "m");
      });
      s.line(1, 13.35, 12.4, 13.35, DIM);
      const L = L0 ?? D.loans.find((l) => l.dir === "borrowed" && l.left > 0);
      if (L) {
        const f = 1 - L.left / L.principal;
        s.gauge(3.1, 15.85, 1.75);
        ring(pBal.i, pBal.x(3.1), pBal.y(15.85), 1.55, 1, [
          { v: f, col: ramp(0.62) },
          { v: 1 - f, col: new THREE.Color(0.06, 0.07, 0.2) },
        ]);
        s.text(
          Math.round(f * 100) + "%",
          3.1,
          16.08,
          0.68,
          "#e4e6f8",
          "center",
          "m",
        );
        s.text("Housing loan", 5.85, 15.1, 0.78, "#e4e6f8", "left", "c", 700);
        s.text(rm(L.left) + " left", 5.85, 16.1, 0.72, "#e4e6f8", "left", "m");
        s.text("of " + rm(L.principal), 5.85, 17, 0.62, MUT, "left", "m");
      }
      s.done();
    }
    function drawPanels() {
      if (future()) {
        drawFuture();
        return drawTrend();
      }
      const m = months[sel],
        cells = D.cells[m],
        ct = cat && cells[cat] ? cells[cat] : null;
      let s = pMonth.s;
      s.glass();
      s.text(monthName(m), 1.2, 2.15, 1.5, "#e4e6f8", "left", "c", 700);
      s.text("Money out", 1.2, 3.55, 0.7, MUT);
      s.text(rm(spent[sel]), 1.2, 5.15, 1.75, "#e4e6f8", "left", "m");
      s.text("Money in", 1.2, 6.4, 0.7, MUT);
      s.text(rm(D.income[m] ?? 0), 4.9, 6.42, 0.92, GREEN, "left", "m");
      const h = cols
          .map((c) => [c, over(sel, c)])
          .sort((a, b) => b[1] - a[1])[0],
        un = cells["To be confirmed"];
      let y = s.wrap(
        h[1]
          ? `${long(h[0])} went ${rm(h[1])} over your usual.`
          : "Nothing is far above your usual.",
        1.2,
        7.7,
        0.74,
        13.4,
        0.94,
        "#eceaf8",
      );
      if (un)
        y = s.wrap(
          `${rm(un.total)} still needs sorting.`,
          1.2,
          y,
          0.74,
          13.4,
          0.94,
          css(tint("To be confirmed")),
        );
      if (coverage(m))
        s.wrap(coverage(m), 1.2, Math.min(y, 10.4), 0.6, 14.4, 0.74, "#ffc48a");
      s.gauge(DON.x, DON.y, DON.R + 0.35);
      s.text(
        ct ? long(cat) : "Spent",
        DON.x,
        DON.y - 0.3,
        ct && long(cat).length > 10 ? 0.56 : 0.68,
        MUT,
        "center",
      );
      s.text(
        num(ct ? ct.total : spent[sel]),
        DON.x,
        DON.y + 0.8,
        1.05,
        "#e4e6f8",
        "center",
        "m",
      );
      s.done();
      drop(donut);
      donut = ring(
        pMonth.i,
        pMonth.x(DON.x),
        pMonth.y(DON.y),
        DON.R,
        2.3,
        cols
          .filter((c) => cells[c])
          .map((c) => ({
            v: cells[c].total,
            c,
            col: ramp(tint(c)),
            lift: c === cat,
            k: cat && c !== cat ? 0.28 : 1,
          })),
        0.6,
      );
      drawTrend();
    }
    function drawTrend() {
      const s = pTrend.s,
        nx = 1.2 + H * mbStep;
      s.glass();
      s.text("Every month", 1.2, 1.3, 0.7, MUT);
      s.box(nx, 1.7, 24.2 - nx, 3.7, 0.15, "rgba(90,110,255,.10)");
      s.line(nx, 1.7, nx, 5.4, "rgba(200,210,255,.7)", 0.04);
      s.text("Estimates", 24.2, 1.3, 0.62, MUT, "right");
      s.line(1.2, 5.4, 24.2, 5.4, DIM);
      months.forEach((q, i) => {
        if (q.endsWith("-01"))
          s.text(
            q.slice(0, 4),
            1.2 + (i + 0.5) * mbStep,
            6.15,
            0.62,
            MUT,
            "center",
            "m",
          );
      });
      s.done();
    }
    /* ---------- the future ---------- */
    const L0 = D.loans.find(
        (l) => l.dir === "borrowed" && l.left > 0 && l.asOf && l.inst > 0,
      ),
      ymN = (m) => +m.slice(0, 4) * 12 + +m.slice(5, 7);
    const loanAt = (m) => {
      if (!L0) return 0;
      let b = L0.left;
      for (let k = ymN(m) - ymN(L0.asOf); k > 0 && b > 0; k--)
        b = Math.max(0, b * (1 + L0.rate / 1200) - L0.inst);
      return b < L0.inst ? 0 : b;
    };
    const loanEnd = () => {
      let m = months.findIndex((q, i) => i >= H && loanAt(q) === 0);
      return m < 0 ? null : months[m];
    };
    const cashAt = (n, on = claimsOn) =>
      D.list.reduce((s, a) => s + Math.max(0, a[1]), 0) +
      n * (inPay + (on ? inOther : 0) - outNow());
    const runsOut = (on) => {
      for (let n = 1; n <= FUT; n++)
        if (cashAt(n, on) < 0) return months[H + n - 1];
      return null;
    };
    const LOW = "#ffb04a";
    function drawFuture() {
      const s = pMonth.s,
        m = months[sel],
        n = sel - H + 1,
        v = cashAt(n),
        o = runsOut(claimsOn),
        alt = runsOut(false);
      drop(donut);
      donut = null;
      s.glass();
      s.text(monthName(m), 1.2, 2.1, 1.3, "#e4e6f8", "left", "c", 700);
      s.box(1.2, 2.75, 3.4, 0.95, 0.25, "rgba(96,110,255,.4)", "#aab4ff");
      s.text("Estimate", 2.9, 3.43, 0.6, "#fff", "center");
      s.text("Cash left by then", 1.2, 4.9, 0.7, MUT);
      s.text(
        v < 0 ? "RM 0" : rm(v),
        1.2,
        6.5,
        1.75,
        v < 0 ? LOW : "#fff",
        "left",
        "m",
      );
      s.wrap(
        o
          ? `At this pace it runs out in ${monthName(o)}.`
          : alt
            ? `On salary alone it would run out in ${monthName(alt)}.`
            : `It lasts past ${monthName(months[months.length - 1])}, even on salary alone.`,
        1.2,
        7.75,
        0.7,
        10.6,
        0.88,
        o ? LOW : "#eceaf8",
      );
      {
        const e = loanEnd();
        if (L0)
          s.text(
            loanAt(m)
              ? `Housing loan: ${rm(loanAt(m))} left`
              : "Housing loan: paid off",
            1.2,
            9.6,
            0.62,
            loanAt(m) ? MUT : GREEN,
          );
        if (e && loanAt(m))
          s.text(`Ends ${monthName(e)}`, 1.2, 10.4, 0.62, MUT);
      }
      const X = 13.2,
        Y = 1.5,
        W = 11.2,
        Hh = 7.1,
        a = Array.from({ length: FUT + 1 }, (_, i) => cashAt(i, true)),
        b = a.map((_, i) => cashAt(i, false)),
        hi = Math.max(...a, ...b, 1) * 1.08,
        px = (i) => X + (i / FUT) * W,
        py = (q) => Y + Hh - (Math.max(0, q) / hi) * Hh,
        q = s.x;
      for (let i = 0; i <= 4; i++)
        s.line(X, Y + (Hh * i) / 4, X + W, Y + (Hh * i) / 4, DIM);
      const path = (l) => {
        q.beginPath();
        l.forEach((z, i) =>
          i
            ? q.lineTo(px(i) * PX, py(z) * PX)
            : q.moveTo(px(0) * PX, py(z) * PX),
        );
      };
      q.beginPath();
      a.forEach((z, i) =>
        i ? q.lineTo(px(i) * PX, py(z) * PX) : q.moveTo(px(0) * PX, py(z) * PX),
      );
      for (let i = FUT; i >= 0; i--) q.lineTo(px(i) * PX, py(b[i]) * PX);
      q.closePath();
      q.fillStyle = "rgba(110,120,255,.16)";
      q.fill();
      for (const [l, col, on] of [
        [b, LOW, !claimsOn],
        [a, "#6fe4ff", claimsOn],
      ]) {
        path(l);
        q.strokeStyle = col;
        q.globalAlpha = on ? 1 : 0.55;
        q.lineWidth = (on ? 0.14 : 0.07) * PX;
        q.lineJoin = "round";
        q.stroke();
        q.globalAlpha = 1;
      }
      s.line(px(n), Y, px(n), Y + Hh, "rgba(230,234,255,.7)", 0.04);
      q.beginPath();
      q.arc(px(n) * PX, py(v) * PX, 0.24 * PX, 0, 7);
      q.fillStyle = "#fff";
      q.fill();
      s.text(num(hi / 1.08), X, Y - 0.25, 0.52, MUT, "left", "m");
      months.slice(H).forEach((z, i) => {
        if (z.endsWith("-01") || i === FUT - 1)
          s.text(
            i === FUT - 1
              ? `${MN[+z.slice(5) - 1].slice(0, 3)} ${z.slice(2, 4)}`
              : "Jan " + z.slice(2, 4),
            px(i + 1),
            Y + Hh + 0.8,
            0.5,
            MUT,
            i === FUT - 1 ? "right" : i ? "center" : "left",
            "m",
          );
      });
      s.box(X, 10.05, 0.34, 0.34, 0.05, "#6fe4ff");
      s.text("Claims keep coming", X + 0.55, 10.4, 0.55, MUT);
      s.box(X + 6.4, 10.05, 0.34, 0.34, 0.05, LOW);
      s.text("Salary only", X + 6.95, 10.4, 0.55, MUT);
      s.done();
    }
    const LVR = { y: 6.3, h: 1.13, x: 6.3, w: 1.84, o: [0, 0.2, 0.5] },
      lvCols = cols.filter((c) => typ[c] > 0).sort((a, b) => typ[b] - typ[a]);
    LVR.h = Math.min(1.13, 9.04 / Math.max(1, lvCols.length));
    function drawLevers() {
      const s = pList.s;
      s.glass();
      s.text(
        "Change your future",
        0.9,
        1.75,
        0.92,
        "#e4e6f8",
        "left",
        "c",
        700,
        11,
      );
      s.text("Cut something and watch your cash.", 0.9, 2.7, 0.58, MUT);
      s.text("Claims and fees coming in", 0.9, 4.2, 0.6, "#e4e6f8");
      s.text(`~${num(inOther)} a month`, 0.9, 4.95, 0.5, GREEN);
      s.box(
        9.4,
        3.55,
        2.4,
        1.3,
        0.65,
        claimsOn ? "rgba(57,255,94,.28)" : "rgba(30,36,90,.7)",
        claimsOn ? GREEN : "rgba(120,135,230,.5)",
        0.05,
      );
      s.text(
        claimsOn ? "On" : "Off",
        10.6,
        4.42,
        0.6,
        claimsOn ? "#eafff0" : MUT,
        "center",
        "c",
        700,
      );
      s.line(0.9, 5.55, 11.8, 5.55, DIM);
      lvCols.forEach((c, i) => {
        const y = LVR.y + i * LVR.h;
        s.box(0.9, y - 0.42, 0.14, 0.95, 0.05, css(tint(c)));
        s.text(long(c), 1.3, y, 0.58, "#e4e6f8", "left", "c", 500, 4.8);
        s.text(
          num(FC[c].total),
          1.3,
          y + 0.55,
          0.5,
          cuts[c] ? GREEN : MUT,
          "left",
          "m",
        );
        LVR.o.forEach((o, k) => {
          const x = LVR.x + k * LVR.w,
            on = (cuts[c] ?? 0) === o;
          s.box(
            x,
            y - 0.45,
            LVR.w - 0.12,
            1,
            0.24,
            on
              ? o
                ? "rgba(57,255,94,.24)"
                : "rgba(96,110,255,.5)"
              : "rgba(30,36,90,.55)",
            on ? (o ? GREEN : "#c9d0ff") : "rgba(120,135,230,.35)",
          );
          s.text(
            o ? `-${o * 100}%` : "Keep",
            x + LVR.w / 2 - 0.06,
            y + 0.25,
            0.52,
            on ? "#fff" : MUT,
            "center",
          );
        });
      });
      const save = cols.reduce((q, c) => q + typ[c] * (cuts[c] ?? 0), 0);
      s.text(
        save
          ? `Saves ${rm(save)} a month`
          : `Typical month: ${rm(outNow())} out`,
        0.9,
        15.55,
        0.62,
        save ? GREEN : "#e4e6f8",
        "left",
        "c",
        500,
        11,
      );
      s.text(
        save
          ? `That is ${rm(save * FUT)} by ${monthName(months[months.length - 1])}`
          : `and ${rm(inPay + (claimsOn ? inOther : 0))} in`,
        0.9,
        16.4,
        0.58,
        save ? GREEN : MUT,
        "left",
        "c",
        500,
        11,
      );
      s.done();
    }
    function lever(c, v) {
      const O = LVR.o;
      cuts[c] = v ?? O[(O.indexOf(cuts[c] ?? 0) + 1) % O.length];
      replan(cols.indexOf(c));
    }
    function replan(ci) {
      plan();
      redraw();
      drawSum(sumH);
      if (ci >= 0) ripple(laneX(ci), 0, 1.5);
      snd?.tick(0.3);
    }
    /* every transaction, scrollable */
    const LH = 1.5,
      LT = 5.35,
      LV = 18.4 - LT - 0.45;
    let scope = "month",
      order = "new",
      who = null,
      L = [],
      scr = 0,
      vel = 0,
      dirty = false,
      Lsub = "",
      Lin = "";
    const chips = () =>
      [
        [
          "scope",
          "month",
          MN[+months[sel].slice(5) - 1].slice(0, 3) +
            " " +
            months[sel].slice(2, 4),
        ],
        ["scope", "all", "All time"],
        ["order", "new", "Newest"],
        ["order", "big", "Biggest"],
      ].map((c, i) => ({
        g: c[0],
        v: c[1],
        t: c[2],
        x: 0.9 + i * 2.76,
        y: 3.4,
        w: 2.62,
        h: 1.35,
      }));
    function buildList(keep) {
      const m = months[sel];
      if (future()) {
        L = [];
        scr = vel = 0;
        dirty = true;
        return;
      }
      L = D.all.filter(
        (t) =>
          (scope === "all" || t.m === m) &&
          (!cat || t.lane === cat) &&
          (!who ||
            (who.acct
              ? t[3] === who.acct
              : t[5] === who.kind && (t.pk ??= payee(t)) === who.payee)),
      );
      L.sort(
        order === "new"
          ? (a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : b[1] - a[1])
          : (a, b) => b[1] - a[1],
      );
      let o = 0,
        n = 0;
      for (const t of L)
        if (t[5] === 0) o += t[1];
        else if (t[5] === 1) n += t[1];
      Lsub = `${num(L.length)} ${L.length === 1 ? "entry" : "entries"}. Out ${num(o)}`;
      Lin = n ? `In ${num(n)}` : "";
      if (!keep) {
        scr = 0;
        vel = 0;
      }
      dirty = true;
    }
    const maxScr = () => Math.max(0, L.length * LH - LV);
    function drawList() {
      dirty = false;
      if (future()) return drawLevers();
      scr = Math.min(maxScr(), Math.max(0, scr));
      const s = pList.s,
        q = s.x;
      s.glass();
      s.text(
        who ? who.name : cat ? long(cat) : "All transactions",
        0.9,
        1.75,
        0.92,
        "#e4e6f8",
        "left",
        "c",
        700,
        who || cat ? 9.4 : 11,
      );
      s.text(Lsub, 0.9, 2.75, 0.58, MUT, "left", "c", 500, 11);
      if (Lin) {
        const w = q.measureText(Lsub + " ").width / PX;
        s.text(Lin, 0.9 + w, 2.75, 0.58, GREEN);
      }
      if (who || cat) {
        s.box(
          10.75,
          0.75,
          1.3,
          1.3,
          0.3,
          "rgba(70,80,190,.35)",
          "rgba(150,166,255,.8)",
        );
        s.line(11.15, 1.15, 11.65, 1.65, "#fff", 0.09);
        s.line(11.65, 1.15, 11.15, 1.65, "#fff", 0.09);
      }
      for (const c of chips()) {
        const on = (c.g === "scope" ? scope : order) === c.v;
        s.box(
          c.x,
          c.y,
          c.w,
          c.h,
          0.3,
          on ? "rgba(96,110,255,.55)" : "rgba(30,36,90,.55)",
          on ? "#c9d0ff" : "rgba(120,135,230,.4)",
        );
        s.text(
          c.t,
          c.x + c.w / 2,
          c.y + 0.86,
          0.56,
          on ? "#fff" : MUT,
          "center",
        );
      }
      q.save();
      q.beginPath();
      q.rect(0, LT * PX, 12.8 * PX, LV * PX);
      q.clip();
      const a = Math.floor(scr / LH);
      for (let i = a; i < Math.min(L.length, a + Math.ceil(LV / LH) + 1); i++) {
        const t = L[i],
          y = LT + i * LH - scr;
        s.box(
          0.9,
          y + 0.17,
          0.14,
          1.12,
          0.05,
          t[5] === 0 ? css(tint(t.lane)) : t[5] === 1 ? GREEN : "#6a719f",
        );
        t.ti ??= clean(t[2]);
        s.text(
          t.ti,
          1.35,
          y + 0.68,
          0.62,
          t[5] === 1 ? GREEN : "#e4e6f8",
          "left",
          "c",
          500,
          6.7,
        );
        s.text(
          (t[5] === 1 ? "+" : "") + num(t[1], 2),
          11.75,
          y + 0.7,
          0.68,
          t[5] === 1 ? GREEN : t[5] === 2 ? MUT : "#fff",
          "right",
          "m",
        );
        s.text(
          `${+t[0].slice(8)} ${MN[+t[0].slice(5, 7) - 1].slice(0, 3)}${scope === "all" ? " " + t[0].slice(0, 4) : ""}, ${t[5] === 0 ? long(t.lane) : t[5] === 1 ? "Money in" : "Transfer"}`,
          1.35,
          y + 1.25,
          0.48,
          MUT,
          "left",
          "c",
          500,
          9,
        );
      }
      q.restore();
      if (!L.length)
        s.text("Nothing here for this month.", 0.9, LT + 1.2, 0.62, MUT);
      const M = maxScr();
      if (M) {
        const h = Math.max(1.2, (LV * LV) / (L.length * LH));
        s.box(12.2, LT, 0.16, LV, 0.08, "rgba(120,135,230,.18)");
        s.box(12.16, LT + (scr / M) * (LV - h), 0.24, h, 0.12, "#8f9bff");
      }
      s.done();
    }
    function drawDeck() {
      const s = deck,
        cells = D.cells[months[sel]];
      s.clear();
      s.box(
        0.1,
        0.02,
        DW - 0.2,
        DZ - 0.1,
        0.5,
        "rgba(5,8,30,.55)",
        "rgba(112,132,255,.45)",
      );
      cols.forEach((c, i) => {
        const w = LANE - 0.24,
          x = dx(laneX(i)) - w / 2,
          v = cells[c]?.total ?? 0,
          on = cat === c,
          ov = over(sel, c),
          col = css(tint(c));
        s.box(
          x,
          0.2,
          w,
          3.55,
          0.28,
          on ? "rgba(90,100,255,.30)" : "rgba(28,32,74,.55)",
          on ? "#e4e6f8" : col + "88",
          on ? 0.06 : 0.03,
        );
        s.text(
          long(c),
          x + w / 2,
          2.15,
          0.54,
          v ? "#eceaf8" : "#8388ad",
          "center",
        );
        s.text(
          v ? num(v) : "0",
          x + w / 2,
          2.88,
          0.7,
          v ? "#e4e6f8" : "#8388ad",
          "center",
          "m",
        );
        if (future() && cuts[c])
          s.text(
            `-${cuts[c] * 100}%`,
            x + w / 2,
            3.48,
            0.5,
            GREEN,
            "center",
            "m",
          );
        if (ov)
          s.text("+" + num(ov), x + w / 2, 3.48, 0.5, "#ffb3c4", "center", "m");
      });
      const y = dz(TR.z),
        fx = dx((trX(H - 1) + trX(H)) / 2);
      s.box(
        fx,
        y - 0.75,
        dx(TR.x1) - fx + 0.35,
        1.5,
        0.3,
        "rgba(90,110,255,.16)",
        "rgba(150,166,255,.5)",
      );
      s.text(
        "Future",
        (fx + dx(TR.x1)) / 2 + 0.1,
        y - 0.98,
        0.5,
        "#c9d0ff",
        "center",
      );
      s.line(dx(TR.x0), y, dx(TR.x1), y, "rgba(120,135,230,.55)", 0.06);
      months.forEach((m, i) => {
        const j = m.endsWith("-01");
        s.line(
          dx(trX(i)),
          y - (j ? 0.5 : 0.25),
          dx(trX(i)),
          y + (j ? 0.5 : 0.25),
          i <= sel && i < H
            ? css(1 - spent[i] / maxSpent)
            : i <= sel
              ? "#fff"
              : "rgba(120,135,230,.4)",
          0.06,
        );
        if (j)
          s.text(m.slice(0, 4), dx(trX(i)), y + 1.25, 0.58, MUT, "center", "m");
      });
      s.done();
    }

    function setTerrain() {
      const P = cat ? pay[sel].filter((q) => q.c === cat) : pay[sel],
        p = tg.attributes.position;
      for (let i = 0; i < tGoal.length; i++) {
        const x = p.getX(i),
          z = p.getZ(i) + 0.2;
        let v = 0;
        for (const q of P) {
          const a = x - q.x,
            b = z - q.z,
            d = a * a * 0.55 + b * b * 0.8;
          if (d < 7) v += q.h * Math.exp(-d) * 0.24;
        }
        tGoal[i] = 2.6 * (1 - Math.exp(-v * 0.42));
      }
    }

    /* floating label that lives in the scene */
    const tipS = new Surface(12, 3.7),
      tip = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tipS.t,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      );
    tip.center.set(0.5, -0.12);
    tip.renderOrder = 20;
    tip.visible = false;
    scene.add(tip);
    let tipK = "";
    function showTip(h) {
      let L = null;
      const at = new V3();
      if (h?.k === "menu") {
        L = ["Menu", "All your pages", ""];
        at.copy(nav.position);
      } else if (h?.k === "flat") {
        L = ["Simple view", "Switch to the flat dashboard", ""];
        at.copy(swap.position);
      } else if (h?.k === "met") {
        L = h.L;
        at.copy(h.at);
      } else if (h?.k === "new") {
        L = ["What\'s new", "Replay your latest payments", ""];
        bNew.getWorldPosition(at);
      } else if (h?.k === "snd") {
        L = [mute ? "Sound is off" : "Sound is on", "Click to change", ""];
        bSnd.getWorldPosition(at);
      } else if (h?.k === "pay" && h.p.ghost) {
        L = [
          rm(h.p.wk),
          `${long(h.p.c)}, a typical week`,
          "Estimate. Click to cut it",
        ];
        at.set(h.p.x, h.p.h, h.p.z);
        table.localToWorld(at);
      } else if (h?.k === "pay") {
        const t = h.p.t;
        L = [
          rm(t[1], 2),
          clean(t[2]),
          `${+t[0].slice(8)} ${MN[+t[0].slice(5, 7) - 1]}, ${long(h.p.c)}`,
        ];
        at.set(h.p.x, h.p.h, h.p.z);
        table.localToWorld(at);
      } else if (h?.k === "month") {
        L = [
          rm(spent[h.i]),
          monthName(months[h.i]),
          h.i >= H ? "Money out, estimate" : "Money out",
        ];
        at.set(MB.x0 + (h.i + 0.5) * mbStep, MB.y + mbH[h.i], 0.8);
        pTrend.i.localToWorld(at);
      } else if ((h?.k === "cat" || h?.k === "pie") && h.at) {
        const u = usual(sel, h.c);
        L = [
          rm(D.cells[months[sel]][h.c].total),
          long(h.c),
          u ? `Usually about ${rm(u)}` : "",
        ];
        at.copy(h.at);
      }
      tip.visible = !!L;
      if (!L) return void (tipK = "");
      tip.position.copy(at);
      const k = L.join("|");
      if (k !== tipK) {
        tipK = k;
        const s = tipS;
        s.clear();
        s.box(
          0.06,
          0.06,
          11.88,
          3.58,
          0.45,
          "rgba(7,8,30,.93)",
          "rgba(150,166,255,.9)",
          0.05,
        );
        s.text(
          L[0],
          0.7,
          1.35,
          1.05,
          L[0][0] === "+" ? GREEN : "#e4e6f8",
          "left",
          "m",
        );
        s.text(L[1], 0.7, 2.25, 0.72, "#eceaf8", "left", "c", 500, 10.6);
        s.text(L[2], 0.7, 3.12, 0.64, MUT, "left", "c", 500, 10.6);
        s.done();
      }
    }

    /* ---------- the four figures along the front edge ---------- */
    const debts = [
      ...D.loans
        .filter(
          (l) => l.dir === "borrowed" && l.status !== "paid" && l.left > 0,
        )
        .map((l) => ({ name: l.name.split(" - ")[0], v: l.left, loan: l })),
      ...D.list
        .filter((a) => a[1] < 0)
        .map((a) => ({ name: a[0], v: -a[1], acct: a[0] })),
    ];
    const add2 = (l, f) => l.reduce((s, q) => s + f(q), 0),
      cash = add2(
        D.list.filter((a) => a[1] > 0),
        (a) => a[1],
      ),
      owed = add2(debts, (q) => q.v),
      lent = add2(
        D.loans.filter((l) => l.dir === "lent" && l.status !== "paid"),
        (l) => l.left,
      ),
      unclaimed = add2(D.claims, (c) => c[1]),
      worth = cash + unclaimed + lent - owed;
    const SUM = [
      [
        "Total cash",
        cash,
        `In ${D.list.filter((a) => a[1] > 0).length} accounts`,
        "bal",
      ],
      ["Net worth", worth, "House value not counted", "net"],
      [
        "Unclaimed",
        unclaimed,
        D.claims.length
          ? `${D.claims.length} claim${D.claims.length > 1 ? "s" : ""} to come`
          : "No claims logged yet",
        "claims",
      ],
      [
        "Total liabilities",
        owed,
        `${debts.length} debt${debts.length === 1 ? "" : "s"}`,
        "owe",
      ],
    ];
    const SW = TX * 2,
      SH = 3.9,
      pSum = new Panel(SW, SH),
      sumX = (i) => 0.5 + (i * (SW - 0.6)) / 4;
    holder.pop();
    table.add(pSum.g);
    pSum.g.rotation.x = -0.55;
    pSum.g.position.set(0, -0.3 - (0.853 * SH) / 2, 11.1 + (0.523 * SH) / 2);
    pSum.s.m.material.depthWrite = false;
    pSum.s.m.material.color.setScalar(0.84);
    let sumH = -1;
    function drawSum(h) {
      sumH = h;
      const s = pSum.s;
      s.clear();
      sumsNow().forEach(([a, v, n], i) => {
        const x = sumX(i),
          c = css((i + 0.4) / 3.8),
          w = (SW - 0.6) / 4 - 0.4;
        s.box(
          x - 0.1,
          0.12,
          w,
          SH - 0.24,
          0.45,
          i === h ? "rgba(60,70,190,.5)" : "rgba(8,9,34,.62)",
        );
        s.box(x + 0.25, 0.6, 0.16, 2.72, 0.07, c);
        s.text(a, x + 0.8, 1.12, 0.84, "#c6caee", "left", "c", 500, w - 1);
        s.text(rm(v), x + 0.8, 2.52, 1.5, "#fff", "left", "m");
        s.text(n, x + 0.8, 3.28, 0.56, MUT, "left", "c", 500, w - 1);
      });
      s.done();
    }
    const sumsNow = () => {
      if (!future()) return SUM;
      const n = sel - H + 1,
        m = months[sel],
        c = Math.max(0, cashAt(n)),
        o = runsOut(claimsOn),
        l =
          loanAt(m) +
          debts.reduce((s, d) => s + (d.loan && d.loan === L0 ? 0 : d.v), 0),
        nt = `Estimate, ${MN[+m.slice(5) - 1].slice(0, 3)} ${m.slice(0, 4)}`;
      return [
        [
          "Total cash",
          c,
          cashAt(n) < 0
            ? `Gone by ${MN[+o.slice(5) - 1].slice(0, 3)} ${o.slice(0, 4)}`
            : nt,
        ],
        ["Net worth", cashAt(n) + unclaimed + lent - l, nt],
        ["Unclaimed", unclaimed, SUM[2][2]],
        ["Total liabilities", l, nt],
      ];
    };
    drawSum(-1);
    {
      const e = document.createElement("p");
      e.className = "sr-only";
      e.textContent = SUM.map((q) => `${q[0]} ${rm(q[1])}, ${q[2]}`).join(". ");
      host.append(e);
    }

    /* ---------- overlays ---------- */
    const overlay = (w, h, o) => {
      const P = new Panel(w, h);
      holder.pop();
      P.s.m.renderOrder = o;
      P.s.m.material.color.setScalar(0.8);
      P.g.visible = false;
      P.a = 0;
      return P;
    };
    const rgt = new V3(),
      upv = new V3(),
      fwd = new V3();
    let oz = { k: 1, x: 0, y: 0 };
    function place(P) {
      const d = Math.min(
          34,
          Math.max(9, cam.position.distanceTo(ctl.target) * P.df),
        ),
        vh = 2 * TAN * d,
        vw = vh * cam.aspect,
        T = tall();
      cam.updateMatrixWorld();
      cam.matrixWorld.extractBasis(rgt, upv, fwd);
      const s = Math.min((vw * (T ? 0.93 : P.fw)) / P.w, (vh * P.fh) / P.h),
        room = Math.max(0, vw / 2 - (P.w * s) / 2 - vw * 0.03);
      const u = vh / innerHeight,
        bx = (T ? 0 : (P.side ?? 0)) * room;
      P.g.scale.setScalar(s * oz.k);
      {
        const lx =
            Math.max(0, (P.w * s * oz.k) / u / 2 - innerWidth / 2 + 14) +
            (oz.k > 1.02 ? Math.abs(bx / u) : 0),
          ly = Math.max(0, (P.h * s * oz.k) / u / 2 - innerHeight / 2 + 14);
        oz.x = Math.min(lx, Math.max(-lx, oz.x));
        oz.y = Math.min(ly, Math.max(-ly, oz.y));
      }
      P.bx = bx / u;
      P.g.position
        .copy(cam.position)
        .addScaledVector(fwd, -d)
        .addScaledVector(rgt, bx + oz.x * u)
        .addScaledVector(upv, -oz.y * u);
      P.g.quaternion.copy(cam.quaternion);
    }
    const xBtn = (s, x, y) => {
      s.box(
        x,
        y,
        1.4,
        1.4,
        0.32,
        "rgba(70,80,190,.35)",
        "rgba(150,166,255,.85)",
        0.04,
      );
      s.line(x + 0.44, y + 0.44, x + 0.96, y + 0.96, "#fff", 0.1);
      s.line(x + 0.96, y + 0.44, x + 0.44, y + 0.96, "#fff", 0.1);
    };

    const pDet = overlay(17, 18, 12);
    pDet.df = 0.4;
    pDet.fw = 0.5;
    pDet.fh = 0.8;
    let det = null,
      same = [];
    const dB = holo(H, pDet.i, 2),
      dH = Array(H).fill(0),
      dG = Array(H).fill(0);
    dB.m.renderOrder = 13;
    const linkG = new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 40 }, () => new V3()),
      ),
      link = new THREE.Line(
        linkG,
        new THREE.LineBasicMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
    link.frustumCulled = false;
    link.renderOrder = 11;
    link.visible = false;
    scene.add(link);
    function openDet(t, side) {
      banT = Math.min(banT, 0.25);
      if (t[5] === 0 && t.m !== months[sel]) {
        const keep = scr;
        go(months.indexOf(t.m));
        if (scope === "all") {
          scr = keep;
          dirty = true;
        }
      }
      stop();
      det = t;
      showTip(null);
      t.pk ??= payee(t);
      same = D.all.filter((q) => q[5] === t[5] && (q.pk ??= payee(q)) === t.pk);
      dG.fill(0);
      for (const q of same) dG[months.indexOf(q.m)] += q[1];
      const mx = Math.max(...dG);
      dG.forEach((v, i) => (dG[i] = (v / mx) * 1.4));
      dH.fill(0);
      const s = pDet.s,
        col = t[5] === 0 ? css(tint(t.lane)) : t[5] === 1 ? GREEN : "#8f98d8",
        W = "#e4e6f8";
      s.glass();
      s.glassSolid();
      s.box(1, 1.05, 0.18, 1.75, 0.06, col);
      s.text(title(t), 1.55, 1.9, 0.95, W, "left", "c", 700, 12.8);
      s.text(
        [
          "Money out",
          "Money in",
          t[10] < 0
            ? "Moved out to another account"
            : "Moved in from another account",
        ][t[5]] + (t[7] ? ", not on a statement yet" : ""),
        1.55,
        2.75,
        0.6,
        MUT,
      );
      xBtn(s, 14.8, 0.8);
      s.text(
        (t[5] === 1 ? "+" : "") + rm(t[1], 2),
        1,
        4.75,
        1.6,
        t[5] === 1 ? GREEN : "#fff",
        "left",
        "m",
      );
      if (t[9] !== "MYR")
        s.text(`${num(t[8], 2)} ${t[9]}`, 16, 4.7, 0.72, MUT, "right", "m");
      s.line(1, 5.4, 16, 5.4, DIM);
      const dt = new Date(t[0] + "T12:00:00"),
        F = [
          [
            "Date",
            `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getDay()]}, ${dt.getDate()} ${MN[dt.getMonth()]} ${dt.getFullYear()}`,
          ],
          ["Category", long(t[4])],
          ["Account", t[3]],
          /visa|world elite/i.test(t[3])
            ? ["Card", t[6] ? "Supplementary" : "Main"]
            : ["Statement", t[7] ? "Not yet" : "Recorded"],
        ];
      F.forEach(([a, b], i) => {
        const x = i % 2 ? 9.7 : 1,
          y = 6.35 + Math.floor(i / 2) * 1.95;
        s.text(a, x, y, 0.54, MUT);
        s.text(
          b,
          x,
          y + 0.84,
          b.length > 24 ? 0.55 : 0.66,
          W,
          "left",
          "c",
          500,
          i % 2 ? 6.4 : 8.4,
        );
      });
      s.text("Bank description", 1, 10.3, 0.54, MUT);
      s.wrap(t[2].slice(0, 100), 1, 11.05, 0.58, 15, 0.74, W);
      s.line(1, 12.3, 16, 12.3, DIM);
      const tt = same.reduce((a, q) => a + q[1], 0),
        first = same.reduce((a, q) => (q[0] < a ? q[0] : a), "9");
      s.text(
        same.length > 1
          ? `${num(same.length)} like this since ${MN[+first.slice(5, 7) - 1].slice(0, 3)} ${first.slice(0, 4)}, ${rm(tt)} in total`
          : "The only one like this",
        1,
        13.1,
        0.6,
        W,
        "left",
        "c",
        500,
        15,
      );
      s.text(
        `By month, ${MN[+months[0].slice(5) - 1].slice(0, 3)} ${months[0].slice(0, 4)} to ${MN[+months[H - 1].slice(5) - 1].slice(0, 3)} ${months[H - 1].slice(0, 4)}`,
        1,
        13.85,
        0.48,
        MUT,
      );
      s.line(1, 15.6, 16, 15.6, DIM);
      if (same.length > 1) {
        s.box(1, 16.05, 15, 1.35, 0.32, "rgba(96,110,255,.5)", "#c9d0ff");
        s.text(
          `See all ${num(same.length)}`,
          8.5,
          16.93,
          0.64,
          "#fff",
          "center",
        );
      }
      s.done();
      pDet.side = side ?? 0;
      pDet.a = 0;
      pDet.g.visible = true;
      oz = { k: 1, x: 0, y: 0 };
      snd?.open();
      place(pDet);
      if (t[5] === 0) {
        const b = pay[sel].find((q) => q.t === t);
        if (b) ripple(b.x, b.z, 1.4);
      }
    }
    function closeDet() {
      banT = Math.min(banT, 0.25);
      det = null;
      pDet.g.visible = false;
      link.visible = false;
    }

    let brk = null;
    function closeBrk() {
      if (!brk) return;
      const P = brk.P;
      brk.rings.forEach(drop);
      scene.remove(P.g);
      P.s.t.dispose();
      P.s.m.geometry.dispose();
      P.s.m.material.dispose();
      brk.veil.geometry.dispose();
      brk.veil.material.dispose();
      brk = null;
    }
    const group = (tx) => {
      const g = new Map();
      for (const t of tx) {
        const k = (t.pk ??= payee(t));
        let o = g.get(k);
        if (!o) g.set(k, (o = { name: title(t), v: 0, n: 0, t, k }));
        o.v += t[1];
        o.n++;
      }
      return [...g.values()].sort((a, b) => b.v - a.v);
    };
    function openBrk(kind, c) {
      closeDet();
      const old = brk;
      closeBrk();
      stop();
      showTip(null);
      let items, head, sub;
      const m = months[sel];
      if (kind === "month") {
        const cells = D.cells[m];
        items = Object.entries(cells)
          .sort((a, b) => b[1].total - a[1].total)
          .map(([k, x]) => {
            const u = usual(sel, k),
              g = group(x.tx);
            return {
              name: long(k),
              v: x.total,
              col: ramp(tint(k)),
              css: css(tint(k)),
              l1: `${num(x.n)} payment${x.n > 1 ? "s" : ""}`,
              l2:
                u === null || k === "To be confirmed"
                  ? `${g.length} payee${g.length > 1 ? "s" : ""}`
                  : Math.abs(x.total - u) < 1
                    ? "Same as usual"
                    : x.total >= u
                      ? `${num(x.total - u)} above usual`
                      : `${num(u - x.total)} below usual`,
              go: () => openBrk("cat", k),
            };
          });
        head = monthName(m);
        sub = `${rm(spent[sel], 2)} in ${items.length} categories. Pick one to split it by payee.`;
      } else if (kind === "cat") {
        const x = D.cells[m][c],
          g = group(x.tx),
          lim = 11;
        items = g.slice(0, g.length > 12 ? lim : 12).map((o) => ({
          name: o.name,
          v: o.v,
          l1: `${o.n} payment${o.n > 1 ? "s" : ""}`,
          l2:
            o.n > 1
              ? `~${num(o.v / o.n)} each`
              : `${+o.t[0].slice(8)} ${MN[+m.slice(5) - 1].slice(0, 3)}`,
          go: () => openDet(o.t),
        }));
        if (g.length > 12) {
          const R = g.slice(lim);
          items.push({
            name: `${R.length} other payees`,
            v: R.reduce((s, o) => s + o.v, 0),
            l1: `${R.reduce((s, o) => s + o.n, 0)} payments`,
            l2: "See the list",
            go: () => {
              closeBrk();
              cat = c;
              redraw();
              if (near !== pList) focus(pList);
            },
          });
        }
        items.forEach((q, i) => {
          const t = items.length > 1 ? i / (items.length - 1) : 0;
          q.col = ramp(t);
          q.css = css(t);
        });
        head = long(c);
        sub = `${rm(x.total, 2)} to ${g.length} payee${g.length > 1 ? "s" : ""} in ${monthName(m)}. Pick one for details.`;
      } else if (kind === "net") {
        const S = [
          ["Cash", cash, "+", "bal", "Adds to it"],
          ["Unclaimed", unclaimed, "+", "claims", "Adds to it"],
          ["Lent out", lent, "+", null, "Adds to it"],
          ["Liabilities", owed, "−", "owe", "Takes away"],
        ].filter((q) => q[1] > 0);
        items = S.map((q, i) => ({
          name: q[0],
          v: q[1],
          tag: q[2],
          col: ramp(q[2] === "+" ? 0.95 - i * 0.12 : 0.05),
          css: css(q[2] === "+" ? 0.95 - i * 0.12 : 0.05),
          l1: q[4],
          l2: "See what's in it",
          go: () => q[3] && openBrk(q[3]),
        }));
        head = `Net worth ${rm(worth, 2)}`;
        sub =
          "Cash and unpaid claims, less debts. House, EPF and investments not counted.";
      } else if (kind === "owe") {
        items = debts.map((q, i) => {
          const t = debts.length > 1 ? (i / (debts.length - 1)) * 0.3 : 0.05,
            as = q.loan?.asOf;
          return {
            name: q.name,
            v: q.v,
            col: ramp(t),
            css: css(t),
            l1: q.loan ? `of ${rm(q.loan.principal)}` : "Card balance",
            l2: as
              ? `As of ${+as.slice(8)} ${MN[+as.slice(5, 7) - 1].slice(0, 3)} ${as.slice(0, 4)}`
              : "See the entries",
            go: () => {
              if (!q.acct) return;
              closeBrk();
              cat = null;
              who = { acct: q.acct, name: q.acct };
              scope = "all";
              redraw();
              if (near !== pList) focus(pList);
            },
          };
        });
        head = `Total liabilities ${rm(owed, 2)}`;
        sub = "Loans and card balances you still owe.";
      } else if (kind === "claims") {
        const all = [...D.claims].sort((a, b) => b[1] - a[1]);
        items = (all.length > 12 ? all.slice(0, 11) : all).map((q, i, l) => {
          const t = l.length > 1 ? i / (l.length - 1) : 0.5;
          return {
            name: q[0],
            v: q[1],
            col: ramp(t),
            css: css(t),
            l1: q[2][0].toUpperCase() + q[2].slice(1),
            l2: `${+q[3].slice(8)} ${MN[+q[3].slice(5, 7) - 1].slice(0, 3)} ${q[3].slice(0, 4)}`,
            go: () => {},
          };
        });
        if (all.length > 12)
          items.push({
            name: `${all.length - 11} other claims`,
            v: add2(all.slice(11), (q) => q[1]),
            col: ramp(1),
            css: css(1),
            l1: "Smaller ones",
            l2: "On the Claims page",
            go: () => {},
          });
        head = `Unclaimed ${rm(unclaimed, 2)}`;
        sub = items.length
          ? "Claims not paid back to you yet."
          : "No claims logged yet. Add them on the Claims page.";
      } else {
        const A = D.list.filter((a) => a[1] > 0);
        items = A.slice(0, 12).map((a, i) => {
          const T = D.all.filter((t) => t[3] === a[0]),
            l = T.reduce((s, t) => (t[0] > s ? t[0] : s), "");
          return {
            name: a[0],
            v: a[1],
            col: ramp(i / Math.max(1, A.length - 1)),
            css: css(i / Math.max(1, A.length - 1)),
            l1: T.length
              ? `${num(T.length)} ${T.length === 1 ? "entry" : "entries"}`
              : "No entries",
            l2: l
              ? `Last ${+l.slice(8)} ${MN[+l.slice(5, 7) - 1].slice(0, 3)} ${l.slice(0, 4)}`
              : "Balance only",
            go: () => {
              if (!T.length) return;
              closeBrk();
              cat = null;
              who = { acct: a[0], name: a[0] };
              scope = "all";
              redraw();
              if (near !== pList) focus(pList);
            },
          };
        });
        head = `Total cash ${rm(cash, 2)}`;
        sub = "Pick an account to see its transactions.";
      }
      const n = items.length,
        C = tall() ? 2 : n > 6 ? 4 : n > 4 ? 3 : n > 1 ? 2 : 1,
        R = Math.ceil(n / C),
        cw = 8.2,
        ch = 4.55,
        W = Math.max(C * (cw + 0.35) + 1.65, 18),
        H = 3.7 + R * (ch + 0.35) + 0.5,
        P = overlay(W, H, 10),
        s = P.s,
        sum = items.reduce((q, i) => q + i.v, 0) || 1,
        x0 = (W - C * (cw + 0.35) + 0.35) / 2;
      P.df = 0.5;
      P.fw = 0.88;
      P.fh = 0.88;
      s.glass();
      s.glassSolid();
      const back = kind === "cat" ? { x: 1, y: 0.8, w: 3.1, h: 1.4 } : null,
        tx = back ? 4.6 : 1;
      if (back) {
        s.box(
          back.x,
          back.y,
          back.w,
          back.h,
          0.32,
          "rgba(70,80,190,.35)",
          "rgba(150,166,255,.85)",
          0.04,
        );
        s.text("Back", back.x + back.w / 2, 1.72, 0.64, "#fff", "center");
      }
      s.text(head, tx, 1.8, 1.05, "#e4e6f8", "left", "c", 700, W - tx - 3);
      s.text(sub, 1, 3.05, 0.6, MUT, "left", "c", 500, W - 2);
      xBtn(s, W - 2.3, 0.8);
      let a = Math.PI / 2;
      const rings = [];
      items.forEach((q, i) => {
        const X = x0 + (i % C) * (cw + 0.35),
          Y = 3.7 + Math.floor(i / C) * (ch + 0.35),
          w = (q.v / sum) * Math.PI * 2,
          pc = (q.v / sum) * 100;
        q.r = { x: X, y: Y, w: cw, h: ch };
        s.box(X, Y, cw, ch, 0.4, "rgba(26,32,84,.55)", q.css + "99");
        const cx = X + 1.85,
          cy = Y + 2.95,
          c2 = s.x;
        c2.strokeStyle = "rgba(130,145,240,.22)";
        c2.lineWidth = 0.5 * PX;
        c2.beginPath();
        c2.arc(cx * PX, cy * PX, 1.1 * PX, 0, 7);
        c2.stroke();
        s.text(
          q.tag ?? (pc < 1 ? "<1%" : Math.round(pc) + "%"),
          cx,
          cy + 0.2,
          0.6,
          "#fff",
          "center",
          "m",
        );
        s.text(
          q.name,
          X + 0.45,
          Y + 0.95,
          0.6,
          "#e4e6f8",
          "left",
          "c",
          700,
          cw - 0.9,
        );
        s.text(num(q.v, 2), X + 3.6, Y + 2.35, 0.82, "#fff", "left", "m");
        s.text(q.l1, X + 3.6, Y + 3.2, 0.5, MUT, "left", "c", 500, cw - 4);
        s.text(q.l2, X + 3.6, Y + 3.95, 0.5, MUT, "left", "c", 500, cw - 4);
        const g = new THREE.Group(),
          gap = Math.min(0.02, w * 0.1),
          sh = new THREE.Shape();
        if (w > 6.27) {
          sh.absarc(0, 0, 1.4, 0, Math.PI * 2, false);
          const h = new THREE.Path();
          h.absarc(0, 0, 0.82, 0, Math.PI * 2, true);
          sh.holes.push(h);
        } else {
          const u = Math.max(w, 0.05);
          sh.absarc(0, 0, 1.4, a - gap, a - u + gap, true);
          sh.absarc(0, 0, 0.82, a - u + gap, a - gap, false);
        }
        g.add(
          new THREE.Mesh(
            new THREE.ExtrudeGeometry(sh, {
              depth: 0.42,
              bevelEnabled: false,
              curveSegments: Math.max(4, Math.ceil(w * 14)),
            }),
            ringMat(q.col),
          ),
        );
        a -= w;
        g.to = new V3(P.x(cx), P.y(cy), 0.12);
        g.from_ = new V3(0, P.y(H / 2), 0.6);
        P.i.add(g);
        rings.push(g);
      });
      s.done();
      const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(400, 400),
        new THREE.MeshBasicMaterial({
          color: "#02030a",
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      veil.position.z = -0.4;
      veil.renderOrder = 9;
      P.g.add(veil);
      P.g.visible = true;
      oz = { k: 1, x: 0, y: 0 };
      snd?.open();
      P.a = old ? 0.55 : 0;
      brk = { P, items, rings, veil, back, W, kind };
      place(P);
    }

    /* ---------- two small pucks that stay in the corner (menu, simple view), and a card for every page ---------- */
    const NAV = 24,
      nav = new THREE.Group(),
      swap = new THREE.Group(),
      corner = [
        { g: nav, k: "menu", x: 0, y: 0 },
        { g: swap, k: "flat", x: 0, y: 0 },
      ];
    {
      const onTop = (m, o) => {
        Object.assign(m.material, {
          transparent: true,
          depthTest: false,
          depthWrite: false,
        });
        m.renderOrder = o;
        return m;
      };
      /* `marks` draws the icon: x, y, width, height of each white bar */
      const make = (g, hue, marks) => {
        const b = puck(1, 0.34, hue);
        b.removeFromParent();
        b.position.set(0, 0, 0);
        b.rotation.x = Math.PI / 2;
        g.add(onTop(b, 24));
        for (const [x, y, w, h] of marks) {
          const m = onTop(
            new THREE.Mesh(
              new THREE.PlaneGeometry(w, h),
              new THREE.MeshBasicMaterial({ color: "#fff", toneMapped: false }),
            ),
            25,
          );
          m.position.set(x, y, 0.2);
          g.add(m);
        }
        g.visible = false;
        scene.add(g);
      };
      make(nav, 0.8, [-0.3, 0, 0.3].map((y) => [0, y, 0.86, 0.13]));
      make(swap, 0.55, [
        [-0.23, 0.23, 0.36, 0.36],
        [0.23, 0.23, 0.36, 0.36],
        [-0.23, -0.23, 0.36, 0.36],
        [0.23, -0.23, 0.36, 0.36],
      ]);
    }
    function holdNav(t) {
      nav.visible = swap.visible = !intro && !brk && !det;
      if (!nav.visible) return;
      const q = getComputedStyle($("#safe")),
        d = 12,
        u = (2 * TAN * d) / innerHeight;
      cam.updateMatrixWorld();
      cam.matrixWorld.extractBasis(rgt, upv, fwd);
      corner.forEach((c, i) => {
        c.x =
          innerWidth -
          NAV -
          14 -
          i * (NAV * 2 + 14) -
          (parseFloat(q.paddingRight) || 0);
        c.y = NAV + 14 + (parseFloat(q.paddingTop) || 0);
        c.g.position
          .copy(cam.position)
          .addScaledVector(fwd, -d)
          .addScaledVector(rgt, (c.x - innerWidth / 2) * u)
          .addScaledVector(upv, (innerHeight / 2 - c.y) * u);
        c.g.quaternion.copy(cam.quaternion);
        c.g.scale.setScalar(NAV * u * (hov?.k === c.k ? 1.12 : 1));
        if (!calm) {
          c.g.rotateX(Math.sin(t * 0.9 + i) * 0.16);
          c.g.rotateY(Math.cos(t * 0.7 + i) * 0.22);
        }
      });
    }
    function openMenu() {
      closeDet();
      closeBrk();
      stop();
      showTip(null);
      const T = tall(),
        C = T ? 2 : 5,
        cw = T ? 8.2 : 6.6,
        ch = T ? 3.6 : 5.2,
        gap = 0.35,
        R = Math.ceil(menu.length / C),
        W = C * (cw + gap) + 1.65,
        H = 3.2 + R * (ch + gap) + 0.5,
        P = overlay(W, H, 10),
        s = P.s,
        x0 = (W - C * (cw + gap) + gap) / 2;
      P.df = 0.5;
      P.fw = 0.8;
      P.fh = 0.88;
      s.glass();
      s.glassSolid();
      s.text("Menu", 1, 2, 1.15, "#e4e6f8", "left", "c", 700);
      xBtn(s, W - 2.3, 0.8);
      const rings = [];
      const items = menu.map((q, i) => {
        const f = i / (menu.length - 1),
          X = x0 + (i % C) * (cw + gap),
          Y = 3.2 + Math.floor(i / C) * (ch + gap),
          tx = T ? X + 2.7 : X + 0.6,
          ty = T ? Y + 1.75 : Y + 3.75;
        s.box(X, Y, cw, ch, 0.4, "rgba(26,32,84,.55)", css(f) + "99");
        s.text(
          q.label,
          tx,
          ty,
          0.78,
          "#fff",
          "left",
          "c",
          700,
          cw - (T ? 3 : 1),
        );
        s.text(
          q.note,
          tx,
          ty + 0.85,
          0.5,
          MUT,
          "left",
          "c",
          500,
          cw - (T ? 3 : 1),
        );
        const g = new THREE.Group(),
          k = T ? 0.8 : 1;
        g.add(
          new THREE.Mesh(
            i % 3 === 0
              ? new THREE.BoxGeometry(k, k, k)
              : i % 3 === 1
                ? new THREE.OctahedronGeometry(0.78 * k)
                : new THREE.CylinderGeometry(0.6 * k, 0.6 * k, 0.9 * k, 6),
            ringMat(ramp(f)),
          ),
        );
        g.children[0].rotation.x = 0.45;
        g.to = new V3(P.x(X + 1.45), P.y(T ? Y + ch / 2 : Y + 1.65), 0.7);
        g.from_ = new V3(0, 0, 0.6);
        P.i.add(g);
        rings.push(g);
        return {
          r: { x: X, y: Y, w: cw, h: ch },
          go: () => {
            closeBrk();
            banner(
              q.label === "Sign out" ? "Signing out" : `Opening ${q.label}`,
              q.note,
              "",
              6,
            );
            q.go();
          },
        };
      });
      s.done();
      const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(400, 400),
        new THREE.MeshBasicMaterial({
          color: "#02030a",
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      veil.position.z = -0.4;
      veil.renderOrder = 9;
      P.g.add(veil);
      P.g.visible = true;
      oz = { k: 1, x: 0, y: 0 };
      snd?.open();
      brk = { P, items, rings, veil, back: null, W, kind: "menu" };
      place(P);
    }

    pList.s.m.material.color.setScalar(0.86);
    /* ---------- state ---------- */
    const slider = $("#slider");
    slider.max = months.length - 1;
    const say = () => {
      const m = months[sel];
      if (future()) {
        slider.value = sel;
        slider.setAttribute("aria-valuetext", `${monthName(m)}, estimate`);
        $("#live").textContent =
          `${monthName(m)}, estimate. Cash left ${rm(Math.max(0, cashAt(sel - H + 1)))}.`;
        return;
      }
      slider.value = sel;
      slider.setAttribute("aria-valuetext", monthName(m));
      $("#live").textContent =
        `${monthName(m)}. Out ${rm(spent[sel])}, in ${rm(D.income[m] ?? 0)}.${cat ? ` ${long(cat)} ${rm(D.cells[m][cat].total)}.` : ""}`;
    };
    const redraw = () => {
      drawPanels();
      buildList(scope === "all" && !cat);
      drawDeck();
      setTerrain();
      setSparks();
      say();
    };
    function go(i) {
      endMets();
      if (!striking) banT = Math.min(banT, 0.25);
      if (snd && i !== sel)
        snd.tick(
          (spent[Math.max(0, Math.min(months.length - 1, i))] ?? 0) / maxSpent,
        );
      closeBrk();
      if (det && det.m !== months[Math.max(0, Math.min(months.length - 1, i))])
        closeDet();
      tipK = "";
      sel = Math.max(0, Math.min(months.length - 1, i));
      if (cat && !D.cells[months[sel]][cat]) cat = null;
      if (future()) {
        cat = null;
        who = null;
      }
      hov = null;
      showTip(null);
      redraw();
      drawSum(sumH);
      ripple(0, 0, 1.25);
      snd?.mood(Math.min(1, spent[sel] / maxSpent), future());
    }
    function pickCat(c) {
      stop();
      who = null;
      closeDet();
      cat = c && c !== cat && D.cells[months[sel]][c] ? c : null;
      redraw();
      if (cat) ripple(laneX(cols.indexOf(cat)), 0, 1.4);
    }
    let timer = 0;
    function stop() {
      clearInterval(timer);
      timer = 0;
      iPlay.visible = true;
      iStop.visible = false;
      $("#play").textContent = "Play";
    }
    function play(a, b, ms) {
      stop();
      cat = null;
      go(a);
      iPlay.visible = false;
      iStop.visible = true;
      $("#play").textContent = "Stop";
      timer = setInterval(() => (sel >= b ? stop() : go(sel + 1)), ms);
    }
    const toggle = () => (timer ? stop() : play(0, H - 1, 620)),
      step = (n) => {
        stop();
        go(sel + n);
      };
    $("#play").onclick = toggle;
    slider.oninput = () => {
      stop();
      go(+slider.value);
    };
    listen(window, "keydown", (e) => {
      if (e.target.closest?.("a,button,input")) return;
      if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === " ") {
        e.preventDefault();
        toggle();
      } else if (e.key === "m" || e.key === "M") {
        if (!e.ctrlKey && !e.metaKey && !e.altKey) openMenu();
      } else if (e.key === "Escape") {
        if (det) return closeDet();
        if (brk) return closeBrk();
        if (cat) pickCat(null);
        home();
      }
    });

    /* ---------- sound: everything is computed, nothing is downloaded ---------- */
    let snd = null,
      actx = null,
      mute = false;
    try {
      mute = localStorage.getItem("fin.mute") === "1";
    } catch {}
    const showMute = () => {
      iOn.visible = !mute;
      iOff.visible = mute;
      bSnd.material.uniforms.k.value = mute ? 0.35 : 1;
    };
    showMute();
    function wake() {
      if (mute) return;
      try {
        actx ??= new AudioContext();
        if (actx.state === "suspended") actx.resume();
        if (!snd) {
          snd = makeSound(actx);
          snd.mood(Math.min(1, spent[sel] / maxSpent), future());
        }
      } catch {}
    }
    function setMute(v) {
      mute = v;
      try {
        localStorage.setItem("fin.mute", v ? "1" : "0");
      } catch {}
      showMute();
      if (v) {
        actx?.suspend();
        snd = null;
        actx?.close();
        actx = null;
      } else {
        wake();
        snd?.open();
      }
      tipK = "";
    }
    listen(document, "visibilitychange", () => {
      if (actx) document.hidden ? actx.suspend() : actx.resume();
    });

    /* ---------- meteors: what came in since the last visit ---------- */
    const MN_ = 14,
      MP = 120,
      mPos = new Float32Array(MN_ * MP * 3),
      mCol = new Float32Array(MN_ * MP * 4),
      mG = new THREE.BufferGeometry();
    mG.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
    mG.setAttribute("iC", new THREE.BufferAttribute(mCol, 4));
    const mPts = new THREE.Points(
      mG,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uS: { value: 1 } },
        vertexShader: `attribute vec4 iC; uniform float uS; varying vec3 c; void main(){ c=iC.rgb; vec4 q=modelViewMatrix*vec4(position,1.); gl_PointSize=clamp(iC.a*uS/max(1.,-q.z),0.,70.); gl_Position=projectionMatrix*q;} `,
        fragmentShader: `varying vec3 c; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(c*(1.-smoothstep(0.,.5,d))*1.6,1.);} `,
      }),
    );
    mPts.frustumCulled = false;
    mPts.renderOrder = 8;
    mPts.visible = false;
    scene.add(mPts);
    const banS = new Surface(26, 4.4),
      ban = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: banS.t,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          opacity: 0,
        }),
      );
    ban.renderOrder = 19;
    ban.visible = false;
    scene.add(ban);
    let banT = 0;
    function banner(a, b, g, sec = 4.5) {
      const s = banS;
      s.clear();
      s.box(
        0.1,
        0.1,
        25.8,
        4.2,
        0.6,
        "rgba(6,7,28,.88)",
        "rgba(150,166,255,.7)",
        0.05,
      );
      s.text(a, 13, 1.85, 1.25, "#fff", "center", "c", 700, 24.5);
      const q = s.x;
      q.font = `500 ${0.85 * PX}px "Chakra Petch"`;
      const w = q.measureText(b + (g ? "   " : "")).width / PX,
        w2 = q.measureText(g).width / PX,
        x = 13 - (w + w2) / 2;
      s.text(b, x, 3.35, 0.85, "#c6caee");
      s.text(g, x + w, 3.35, 0.85, GREEN);
      s.done();
      ban.visible = true;
      banT = sec;
    }
    const hash = (t) => {
      let h = 7;
      for (const c of `${t[0]}|${t[1]}|${t[2]}|${t[3]}`)
        h = (h * 31 + c.charCodeAt(0)) | 0;
      return h;
    };
    /* only number codes are remembered on this device, never the payments themselves */
    const NEWS = (() => {
      const f = D.all
        .filter((t) => t[5] !== 2)
        .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : b[1] - a[1]))
        .slice(0, 600);
      let old = null;
      try {
        old = JSON.parse(localStorage.getItem("fin.seen"));
        localStorage.setItem(
          "fin.seen",
          JSON.stringify({
            at: new Date().toLocaleDateString("en-CA"),
            h: f.map(hash),
          }),
        );
      } catch {}
      if (old?.h) {
        const S = new Set(old.h),
          n = f.filter((t) => !S.has(hash(t)));
        if (n.length) return { fresh: true, at: old.at, list: n };
      }
      return { fresh: false, list: f.slice(0, 12) };
    })();
    let again = false;
    try {
      again = sessionStorage.getItem("fin.opened") === "1";
      sessionStorage.setItem("fin.opened", "1");
    } catch {}
    let mets = [],
      metT = 0,
      shake = 0,
      striking = false;
    const RIMG = [0.03, 1, 0.13];
    function strike() {
      if (!NEWS.list.length) return;
      if (calm) {
        cat = who = null;
        scope = "all";
        order = "new";
        scr = 0;
        redraw();
        return void banner(
          NEWS.fresh
            ? `${NEWS.list.length} new payments`
            : "Your latest payments",
          "They are at the top of the list",
          "",
        );
      }
      endMets();
      stop();
      closeBrk();
      closeDet();
      const by = {};
      for (const t of NEWS.list) (by[t.m] ??= []).push(t);
      const m = Object.keys(by).sort(
          (a, b) => by[b].length - by[a].length || (a < b ? 1 : -1),
        )[0],
        l = by[m].sort((a, b) => a[1] - b[1]).slice(-MN_);
      striking = true;
      cat = null;
      who = null;
      scope = "month";
      order = "new";
      go(months.indexOf(m));
      if (near) home();
      striking = false;
      const mx = Math.max(...l.map((t) => t[1]));
      metT = 0;
      mPts.visible = true;
      mCol.fill(0);
      mets = l.map((t, i) => {
        const p = t[5] === 0 ? pay[sel].find((q) => q.t === t) : null,
          to = p ? new V3(p.x, p.h, p.z) : new V3(-TX, 0.2, 2);
        if (p) p.hold = true;
        table.localToWorld(to);
        const v = Math.min(1, 0.18 + 0.82 * Math.sqrt(t[1] / mx)),
          side = (Math.random() - 0.5) * 46;
        return {
          t,
          p,
          to,
          v,
          at: 1.1 + i * 0.52,
          dur: 0.95,
          from: to
            .clone()
            .add(
              new V3(
                side - 8,
                46 + Math.random() * 16,
                -46 - Math.random() * 26,
              ),
            ),
          col: p ? ramp(tint(p.c)).toArray() : RIMG,
          pan: Math.max(-1, Math.min(1, to.x / 16)),
          dir: Array.from({ length: MP }, () => {
            const a = Math.random() * 6.283,
              u = Math.random();
            return [
              Math.cos(a) * (0.4 + u),
              0.6 + Math.random() * 1.7,
              Math.sin(a) * (0.4 + u),
            ];
          }),
        };
      });
      {
        const since = NEWS.fresh ? new Date(NEWS.at + "T12:00") : null;
        banner(
          NEWS.fresh
            ? `${NEWS.list.length} new since ${since.getDate()} ${MN[since.getMonth()]}`
            : "Your latest payments",
          `${l.length} landing now in ${monthName(m)}`,
          "",
          2.6,
        );
      }
    }
    function endMets() {
      if (striking || !mets.length) return;
      for (const q of mets) if (q.p) q.p.hold = false;
      mets = [];
      mPts.visible = false;
    }
    function runMets(dt) {
      shake *= Math.exp(-dt * 7);
      if (banT > 0) {
        banT -= dt;
        ban.material.opacity = Math.min(1, Math.max(0, banT * 2.2));
        if (banT <= 0) ban.visible = false;
        const d = cam.position.distanceTo(ctl.target) * 0.55,
          w = Math.min(2 * TAN * d * cam.aspect * 0.86, 2 * TAN * d * 0.62),
          low = parseFloat(getComputedStyle($("#safe")).paddingTop) || 0;
        cam.updateMatrixWorld();
        cam.matrixWorld.extractBasis(rgt, upv, fwd);
        ban.position
          .copy(cam.position)
          .addScaledVector(fwd, -d)
          .addScaledVector(upv, 2 * TAN * d * (0.36 - low / innerHeight));
        ban.scale.set(w, (w * 4.4) / 26, 1);
      }
      if (!mets.length) return;
      metT += dt;
      let left = false;
      mets.forEach((q, i) => {
        const T = metT - q.at,
          f = T / q.dur;
        if (!q.fell && T > 0) {
          q.fell = true;
          snd?.fall(q.dur, q.pan);
        }
        if (!q.hit && f >= 1) {
          q.hit = true;
          if (q.p) q.p.hold = false;
          {
            const l = table.worldToLocal(q.to.clone());
            ripple(l.x, l.z, 1 + q.v * 1.6);
          }
          shake = Math.max(shake, q.v * 0.55);
          snd?.thud(q.v, q.pan, !q.p);
          showTip({
            k: "met",
            at: q.to,
            L: [
              (q.p ? "" : "+") + rm(q.t[1], 2),
              title(q.t),
              `${+q.t[0].slice(8)} ${MN[+q.t[0].slice(5, 7) - 1]}, ${q.p ? long(q.p.c) : "Money in"}`,
            ],
          });
        }
        if (T < 1.0 + q.dur) left = true;
        for (let j = 0; j < MP; j++) {
          const o = i * MP + j,
            n = o * 3,
            c = o * 4;
          let a = 0,
            s = 0;
          if (f > 0 && f < 1) {
            const e = Math.max(0, f * f - j * 0.0032 * (0.35 + f)),
              k = 1 - j / MP;
            mPos[n] =
              q.from.x +
              (q.to.x - q.from.x) * e +
              (((j * 37) % 11) - 5) * 0.0009 * j;
            mPos[n + 1] = q.from.y + (q.to.y - q.from.y) * e;
            mPos[n + 2] = q.from.z + (q.to.z - q.from.z) * e;
            a = e > 0 ? k * k * (0.35 + 0.5 * q.v) : 0;
            s = (j ? 900 : 1900) * (0.45 + 0.55 * q.v) * (0.35 + 0.65 * k);
          } else if (f >= 1) {
            const u = T - q.dur,
              d = q.dir[j],
              z = 1.6 + 4.2 * q.v;
            mPos[n] = q.to.x + d[0] * z * u;
            mPos[n + 1] = q.to.y + d[1] * z * u - 7 * u * u;
            mPos[n + 2] = q.to.z + d[2] * z * u;
            a = Math.max(0, 1 - u / 0.95) * 0.9;
            s = (j ? 330 : 4200 * Math.max(0, 1 - u * 4)) * (0.4 + 0.6 * q.v);
          }
          const w = j ? 0.12 : 0.6;
          for (let k = 0; k < 3; k++)
            mCol[c + k] = (q.col[k] * (1 - w) + w) * a;
          mCol[c + 3] = s;
        }
      });
      mG.attributes.position.needsUpdate = mG.attributes.iC.needsUpdate = true;
      mPts.material.uniforms.uS.value = (innerHeight * res) / 900;
      if (!left) {
        const o = mets.reduce((s, q) => s + (q.p ? q.t[1] : 0), 0),
          n = mets.reduce((s, q) => s + (q.p ? 0 : q.t[1]), 0);
        banner(
          `${mets.length} payment${mets.length > 1 ? "s" : ""} landed`,
          `${rm(o)} out`,
          n ? `+${rm(n)} in` : "",
          4,
        );
        endMets();
        showTip(null);
      }
    }

    /* ---------- camera ---------- */
    const ctl = new OrbitControls(cam, canvas);
    Object.assign(ctl, {
      enableDamping: true,
      dampingFactor: 0.07,
      enablePan: true,
      screenSpacePanning: true,
      panSpeed: 1,
      minDistance: 5,
      maxDistance: 130,
      minPolarAngle: 0.2,
      maxPolarAngle: 1.85,
      minAzimuthAngle: -1.35,
      maxAzimuthAngle: 1.35,
      rotateSpeed: 0.45,
      zoomSpeed: 0.7,
    });
    const rt = new THREE.WebGLRenderTarget(4, 4, {
        type: THREE.HalfFloatType,
        samples: 2,
      }),
      composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, cam));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.46, 0.45, 0.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    bloom.radius = 0.7;
    for (const m of bloom.separableBlurMaterials) {
      const c = m.uniforms.gaussianCoefficients.value,
        s = c.length / 2.5;
      for (let i = 0; i < c.length; i++)
        c[i] = Math.exp((-0.5 * i * i) / (s * s));
    }
    ctl.addEventListener("start", () => {
      fly = null;
      atHome = false;
    });
    cleanup = () => {
      stop();
      ctl.dispose();
      actx?.close();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
    let born = 0,
      touched = -1e9,
      fly = null,
      near = null,
      res = 0;
    const tall = () => innerWidth / innerHeight < 0.85;
    const flyTo = (p, t) => {
      if (calm) {
        cam.position.copy(p);
        ctl.target.copy(t);
        return;
      }
      fly = { p0: cam.position.clone(), t0: ctl.target.clone(), p, t, k: 0 };
    };
    /* the part of the screen the clock and home bar leave free */
    const insets = () => {
      const q = getComputedStyle($("#safe"));
      return [parseFloat(q.paddingTop) || 0, parseFloat(q.paddingBottom) || 0];
    };
    /* phones look straight on, so both edges line up with the screen */
    const AZ = () => (tall() ? 0 : 0.17),
      EL = () => (tall() ? 0.3 : 0.4);
    let fit = null;
    const sizeKey = () => [innerWidth, innerHeight, ...insets()].join();
    function homeAt() {
      const key = sizeKey();
      if (fit?.key !== key) {
        fit = tall() ? fitTall(...insets()) : fitWide();
        fit.key = key;
      }
      return [fit.p.clone(), fit.t.clone()];
    }
    function seat(t, d) {
      const az = AZ(),
        el = EL();
      return {
        t,
        p: new V3(
          t.x + d * Math.sin(az) * Math.cos(el),
          t.y + d * Math.sin(el),
          t.z + d * Math.cos(az) * Math.cos(el),
        ),
      };
    }
    function fitWide() {
      const a = innerWidth / innerHeight;
      return seat(
        new V3(0, 2.1, 0),
        Math.max(23 / (TAN * a), 18.2 / TAN) + 10,
      );
    }
    /* upright phones: measure every panel and fill the free part of the screen,
       below the two round buttons and above the home bar */
    function fitTall(top, end) {
      scene.updateMatrixWorld(true);
      const pts = [];
      for (const m of [...holder.map((h) => h.s.m), pSum.s.m, deck.m]) {
        m.geometry.computeBoundingBox();
        const { min, max } = m.geometry.boundingBox;
        for (const x of [min.x, max.x])
          for (const y of [min.y, max.y])
            for (const z of [min.z, max.z])
              pts.push(m.localToWorld(new V3(x, y, z)));
      }
      const w = innerWidth,
        h = innerHeight,
        x0 = 9,
        x1 = w - 9,
        y0 = top + NAV * 2 + 24,
        y1 = h - Math.max(end, 10) - 4,
        el = EL(),
        up = new V3(0, Math.cos(el), -Math.sin(el)),
        out = new V3(0, Math.sin(el), Math.cos(el)),
        q = new V3(),
        t = new V3(0, 12, 0);
      let d = 90;
      for (let i = 0; i < 40; i++) {
        let l = 1e9,
          r = -1e9,
          a = 1e9,
          b = -1e9;
        for (const v of pts) {
          q.copy(v).sub(t);
          const k = h / 2 / TAN / Math.max(1, d - q.dot(out)),
            x = w / 2 + q.x * k,
            y = h / 2 - q.dot(up) * k;
          l = Math.min(l, x);
          r = Math.max(r, x);
          a = Math.min(a, y);
          b = Math.max(b, y);
        }
        const u = (2 * TAN * d) / h;
        t.x += ((l + r - x0 - x1) / 2) * u;
        t.addScaledVector(up, (-(a + b - y0 - y1) / 2) * u);
        d *= Math.max((r - l) / (x1 - x0), (b - a) / (y1 - y0));
      }
      return seat(t, Math.min(ctl.maxDistance, d));
    }
    /* true until the view is moved by hand, so a late change of screen size
       (iPhone apps settle theirs just after opening) can aim it again */
    let atHome = true;
    function toHome() {
      const [p, t] = homeAt();
      fly = null;
      cam.position.copy(p);
      ctl.target.copy(t);
      ctl.update();
    }
    function home() {
      near = null;
      atHome = true;
      glide = 0;
      flyTo(...homeAt());
      touched = performance.now() - 2500;
    }
    function focus(o) {
      if (near === o) return home();
      near = o;
      atHome = false;
      glide = 0;
      const a = innerWidth / innerHeight,
        c = new V3(),
        n = new V3();
      let w, h;
      if (o === table) {
        table.getWorldPosition(c);
        w = TX * 2.1 * table.scale.x;
        h = 19 * table.scale.x;
        n.set(0, 0.62, 0.78);
        c.y += 1;
      } else if (o === deckG) {
        deck.m.getWorldPosition(c);
        w = DW * deckG.scale.x;
        h = DZ * deckG.scale.x;
        n.set(0, 1, 0).applyQuaternion(deckG.quaternion);
      } else {
        o.g.getWorldPosition(c);
        n.set(0, 0, 1).applyQuaternion(o.g.quaternion);
        w = o.w * o.g.scale.x;
        h = o.h * o.g.scale.x;
      }
      flyTo(
        c
          .clone()
          .addScaledVector(
            n.normalize(),
            Math.max(w / 2 / (TAN * a), h / 2 / TAN) * 1.1,
          ),
        c,
      );
      touched = 1e15;
    }
    function arrange() {
      const T = tall(),
        put = (p, x, y, z, r, s = 1) => {
          p.g.position.set(x, y, z);
          p.g.rotation.set(0, r, 0);
          p.g.scale.setScalar(s);
          p.home = [x, y, z];
        };
      if (T) {
        put(pMonth, 0, 13.6, -11, 0);
        put(pTrend, 0, 4.3, -10.4, 0);
        put(pBal, -6.75, 29, -10.6, 0.1, 0.96);
        put(pList, 6.85, 29, -10.6, -0.1, 0.96);
        table.scale.setScalar(0.72);
        table.position.set(0, 0, -0.5);
        deckG.scale.setScalar(0.64);
        deckG.position.set(0.3, -3.5, 9.2);
      } else {
        put(pMonth, 0, 13.4, -13, 0);
        put(pTrend, 0, 4.1, -12.2, 0);
        put(
          pBal,
          -13.7 - 6.7 * Math.cos(0.82),
          9.6,
          -12.6 + 6.7 * Math.sin(0.82),
          0.82,
        );
        put(
          pList,
          13.7 + 6.4 * Math.cos(0.82),
          9.6,
          -12.6 + 6.4 * Math.sin(0.82),
          -0.82,
        );
        table.scale.setScalar(0.84);
        table.position.set(0, 0, 0);
        deckG.scale.setScalar(0.84);
        deckG.position.set(0, -4.1, 11.5);
      }
      deckG.rotation.x = 0.6;
    }
    function size() {
      const w = innerWidth,
        h = innerHeight;
      res =
        res ||
        Math.min(
          devicePixelRatio * (w * h < 6e5 ? 1.35 : 1),
          w * h < 6e5 ? 2 : 1.25,
        );
      renderer.setPixelRatio(res);
      renderer.setSize(w, h, false);
      composer.setPixelRatio(res);
      composer.setSize(w, h);
      bloom.setSize(Math.round(w * 0.36), Math.round(h * 0.36));
      backRT.setSize(
        Math.round(w * Math.max(0.55, res * 0.5)),
        Math.round(h * Math.max(0.55, res * 0.5)),
      );
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
    let lastW = innerWidth,
      lastH = innerHeight;
    const resized = () => {
      const bar =
        innerWidth === lastW && Math.abs(innerHeight - lastH) < lastH * 0.28;
      lastW = innerWidth;
      lastH = innerHeight;
      if (bar) {
        size();
        arrange();
        if (atHome && !intro) toHome();
        return;
      }
      if (intro) endIntro();
      res = 0;
      size();
      arrange();
      near = null;
      atHome = true;
      glide = 0;
      toHome();
      if (brk) closeBrk();
      if (det) place(pDet);
    };
    listen(window, "resize", resized);
    /* an iPhone app can change size, or learn about the notch, without saying so */
    let seen = "",
      beat = 0;
    function settle() {
      if (beat++ % 10) return;
      const key = sizeKey();
      if (key === seen) return;
      seen = key;
      if (innerWidth !== lastW || innerHeight !== lastH) resized();
      else if (atHome && !intro) toHome();
    }

    /* ---------- opening: swirling bits lock together into the interface ---------- */
    const SNAP = 3.7;
    let intro = null;
    function makeIntro() {
      scene.updateMatrixWorld(true);
      const N = tall() ? 17000 : 28000,
        T = new Float32Array(N * 3),
        C = new Float32Array(N * 3),
        R = new Float32Array(N * 4);
      for (let i = 0; i < R.length; i++) R[i] = Math.random();
      let n = 0;
      const v = new V3(),
        cv = document.createElement("canvas"),
        cx = cv.getContext("2d", { willReadFrequently: true }),
        put = (q, r, g, b) => {
          if (n >= N) return;
          q.toArray(T, n * 3);
          C.set([r, g, b], n * 3);
          n++;
        };
      const surf = (S, count) => {
        const w = (cv.width = Math.round(S.w * 14)),
          h = (cv.height = Math.round(S.h * 14));
        cx.clearRect(0, 0, w, h);
        cx.drawImage(S.c, 0, 0, w, h);
        const d = cx.getImageData(0, 0, w, h).data,
          hit = [];
        for (let i = 0; i < d.length; i += 4)
          if (Math.max(d[i], d[i + 1], d[i + 2]) * d[i + 3] > 85 * 255)
            hit.push(i);
        if (hit.length)
          for (let k = 0; k < count; k++) {
            const i = hit[(Math.random() * hit.length) | 0],
              j = i / 4;
            v.set(
              (((j % w) + Math.random()) / w - 0.5) * S.w,
              (0.5 - (Math.floor(j / w) + Math.random()) / h) * S.h,
              0,
            );
            S.m.localToWorld(v);
            put(
              v,
              (d[i] / 255) ** 2.2,
              (d[i + 1] / 255) ** 2.2,
              (d[i + 2] / 255) ** 2.2,
            );
          }
      };
      const arc = (g, R1, R0, count) => {
        if (!g) return;
        for (let k = 0; k < count; k++) {
          const u = Math.PI / 2 - Math.random() * Math.PI * 2,
            q = g.arcs.find((z) => u <= z.from && u > z.to) ?? g.arcs[0];
          if (!q) return;
          const r = Math.sqrt(R0 * R0 + Math.random() * (R1 * R1 - R0 * R0));
          v.set(Math.cos(u) * r, Math.sin(u) * r, 0.5);
          g.localToWorld(v);
          put(v, q.col.r, q.col.g, q.col.b);
        }
      };
      const F = N / 28000;
      surf(pMonth.s, 3600 * F);
      surf(pTrend.s, 1500 * F);
      surf(pList.s, 3600 * F);
      surf(pBal.s, 3400 * F);
      surf(pSum.s, 2200 * F);
      surf(deck, 3600 * F);
      arc(donut, DON.R, 2.3, 1500 * F);
      arc(balRing, 2, 1.2, 500 * F);
      for (let k = 0; k < 1700 * F; k++) {
        const u = Math.random() * 4,
          e = Math.random() * 2 - 1;
        v.set(
          u < 1 ? e * TX : u < 2 ? e * TX : u < 3 ? -TX : TX,
          0,
          u < 1 ? -10.8 : u < 2 ? 10.7 : e * 10.8,
        );
        const c = ramp(v.x / (TX * 2) + 0.5);
        table.localToWorld(v);
        put(v, c.r, c.g, c.b);
      }
      for (let k = 0; k < 1500 * F; k++) {
        const i = (Math.random() * months.length) | 0;
        v.set(
          MB.x0 + (i + 0.5) * mbStep + (Math.random() - 0.5) * mbStep * 0.6,
          MB.y + Math.random() * (spent[i] / maxSpent) * MB.h,
          0.45,
        );
        const c = ramp(1 - Math.pow(spent[i] / maxSpent, 0.8));
        pTrend.i.localToWorld(v);
        put(v, c.r, c.g, c.b);
      }
      const P = pay[sel];
      while (n < N) {
        const q = weighted(P);
        if (!q) break;
        const c = ramp(tint(q.c));
        v.set(
          q.x + (Math.random() - 0.5) * 0.46,
          Math.random() * q.h,
          q.z + (Math.random() - 0.5) * 0.46,
        );
        table.localToWorld(v);
        put(v, c.r, c.g, c.b);
      }
      const a = document.createElement("canvas");
      a.width = 128;
      a.height = 64;
      const q = a.getContext("2d");
      q.font = '400 62px "Share Tech Mono"';
      q.fillStyle = "#fff";
      q.textAlign = "center";
      q.textBaseline = "middle";
      q.fillText("0", 32, 34);
      q.fillText("1", 96, 34);
      const at = new THREE.CanvasTexture(a);
      at.flipY = false;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(T, 3));
      g.setAttribute("iC", new THREE.BufferAttribute(C, 3));
      g.setAttribute("iR", new THREE.BufferAttribute(R, 4));
      const m = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uA: { value: 0 },
            uG: { value: -1 },
            uZ: { value: 0 },
            uS: { value: 1 },
            at: { value: at },
          },
          vertexShader: `attribute vec3 iC; attribute vec4 iR; uniform float uA,uG,uZ,uS; varying vec3 c; varying vec2 k; ${GL} mat2 rot(float a){ float s=sin(a),q=cos(a); return mat2(q,-s,s,q);} void main(){ float r=4.+50.*pow(iR.x,.75); float an=iR.y*6.2832+uA*(26./(9.+r)); float arm=floor(iR.y*3.)/3.*6.2832; an=mix(an,arm+r*.11+uA*(26./(9.+r))+(iR.w-.5)*.9,.72); vec3 sw=vec3(cos(an)*r,5.+(iR.z-.5)*(2.5+r*.42)+sin(uA*.9+iR.w*6.28+r*.12)*2.2,sin(an)*r);
    float st=iR.w*1.15+.25*iR.x; float e=clamp((uG-st)/2.05,0.,1.); e=e*e*e*(e*(e*6.-15.)+10.); vec3 q=mix(sw,position,e); q.xz=rot((1.-e)*e*(3.4+iR.x*2.4))*q.xz; q.y+=sin(e*3.14159)*(iR.z-.5)*16.; q+=normalize(position-vec3(0.,4.,2.)+iR.xyz*.01)*uZ*(1.+5.*iR.x)*step(.0001,uZ);
    vec3 far=ramp(clamp(q.x/70.+.5,0.,1.))*(.35+.8*iR.w); c=mix(far,iC*.95+.02,e)*(1.-uZ)*(1.-uZ); k=vec2(step(.5,iR.z),e); vec4 z=modelViewMatrix*vec4(q,1.); gl_PointSize=clamp(mix(780.+700.*iR.w*iR.w,165.,smoothstep(.55,1.,e))*uS/max(2.,-z.z),1.,38.); gl_Position=projectionMatrix*z;} `,
          fragmentShader: `varying vec3 c; varying vec2 k; uniform sampler2D at; void main(){ float t=texture2D(at,vec2((gl_PointCoord.x+k.x)*.5,gl_PointCoord.y)).a; t=mix(t,1.,smoothstep(.75,1.,k.y)); if(t<.05) discard; gl_FragColor=vec4(c*t,1.);} `,
        }),
      );
      m.frustumCulled = false;
      m.renderOrder = 30;
      scene.add(m);
      const s = new Surface(14, 3);
      s.text("Tap to begin", 7, 1.9, 1.5, "#eef0ff", "center", "c", 700);
      s.done();
      const say = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: s.t,
          transparent: true,
          depthTest: false,
          opacity: 0,
          toneMapped: false,
        }),
      );
      say.renderOrder = 31;
      scene.add(say);
      intro = { m, say, a: 0, g: -1, z: 0 };
      [table, deckG, ...holder.map((h) => h.g)].forEach(
        (o) => (o.visible = false),
      );
      wake();
      if (actx?.state === "running") begin();
    }
    function begin() {
      if (!intro || intro.g >= 0) return;
      intro.g = 0;
      wake();
      snd?.riser(SNAP);
    }
    function snapNow() {
      if (!intro || intro.z) return;
      intro.z = 0.0001;
      born = 0;
      [table, deckG, ...holder.map((h) => h.g)].forEach(
        (o) => (o.visible = true),
      );
      snd?.snap();
      shake = 0.5;
      ripple(0, 0, 3);
      ripple(0, 0, 1.6);
    }
    function endIntro() {
      if (!intro) return;
      if (!intro.z) snapNow();
      scene.remove(intro.m, intro.say);
      intro.m.geometry.dispose();
      intro.m.material.uniforms.at.value.dispose();
      intro.m.material.dispose();
      intro.say.material.map.dispose();
      intro.say.material.dispose();
      intro = null;
      touched = performance.now();
    }
    function runIntro(dt) {
      const I = intro,
        u = I.m.material.uniforms;
      I.a += dt;
      if (I.g < 0) {
        if (I.a > 4.5) begin();
      } else if (!I.z) {
        I.g += dt;
        if (I.g >= SNAP) snapNow();
      } else {
        I.z = Math.min(1, I.z + dt / 0.95);
      }
      u.uA.value = I.a * (1 + Math.max(0, I.g) * 0.25);
      u.uG.value = I.g;
      u.uZ.value = I.z < 0.001 ? 0 : I.z;
      u.uS.value = (innerHeight * res) / 900;
      const e0 = Math.min(1, Math.max(0, I.g) / (SNAP + 0.1)),
        e = I.z ? 1 : e0 * e0 * (3 - 2 * e0),
        [p, t] = homeAt(),
        d = p.distanceTo(t),
        az = -1.15 + I.a * 0.05,
        el = 0.95,
        h = AZ(),
        eh = EL(),
        A = az + (h - az) * e,
        E = el + (eh - el) * e,
        dd = d * (0.82 + 0.18 * e);
      cam.position.set(
        t.x + dd * Math.sin(A) * Math.cos(E),
        t.y + dd * Math.sin(E),
        t.z + dd * Math.cos(A) * Math.cos(E),
      );
      ctl.target.copy(t);
      {
        const q =
          (I.g < 0 && I.a > 0.7 ? 1 : 0) * (0.65 + 0.35 * Math.sin(I.a * 3));
        I.say.material.opacity +=
          (q - I.say.material.opacity) * Math.min(1, dt * 6);
        cam.updateMatrixWorld();
        cam.matrixWorld.extractBasis(rgt, upv, fwd);
        const w = Math.min(2 * TAN * 30 * cam.aspect * 0.5, 9);
        I.say.position.copy(cam.position).addScaledVector(fwd, -30);
        I.say.scale.set(w, (w * 3) / 14, 1);
      }
      if (I.z >= 1) endIntro();
    }
    /* while it plays: one tap starts it, the next skips to the end */
    for (const t of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "wheel",
      "keydown",
    ])
      listen(
        window,
        t,
        (e) => {
          if (!intro) {
            if (t === "pointerdown" || t === "keydown") wake();
            return;
          }
          e.stopImmediatePropagation();
          if (e.cancelable && t === "wheel") e.preventDefault();
          if (t === "pointerdown" || t === "keydown") {
            if (intro.g < 0) begin();
            else if (intro.g > 0.4 && !intro.z) snapNow();
          }
        },
        { capture: true, passive: false },
      );

    /* ---------- pointer ---------- */
    const ray = new THREE.Raycaster(),
      bx = new THREE.Box3(),
      hp = new V3(),
      pt = new THREE.Vector2(),
      inv = new THREE.Matrix4(),
      lr = new THREE.Ray();
    const aim = (e) => {
      pt.set(
        (e.clientX / innerWidth) * 2 - 1,
        -(e.clientY / innerHeight) * 2 + 1,
      );
      ray.setFromCamera(pt, cam);
    };
    const ppu = (P) =>
      innerHeight /
      ((2 * TAN * P.s.m.getWorldPosition(hp).distanceTo(cam.position)) /
        P.g.scale.x);
    const inR = (x, y, r) =>
      r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    function hit(e) {
      const c =
        nav.visible &&
        corner.find((c) => Math.hypot(e.clientX - c.x, e.clientY - c.y) < NAV + 5);
      if (c) return { k: c.k };
      aim(e);
      let best = null,
        bd = 1e9;
      const take = (d, b) => {
        if (d < bd) {
          bd = d;
          best = b;
        }
      };
      if (det) {
        const q = ray.intersectObject(pDet.s.m, false)[0];
        if (q) {
          const x = q.uv.x * pDet.w,
            y = (1 - q.uv.y) * pDet.h;
          return inR(x, y, { x: 14.3, y: 0.3, w: 2.6, h: 2.4 })
            ? { k: "detX" }
            : same.length > 1 && y > 15.8 && y < 17.6
              ? { k: "detAll" }
              : { k: "still" };
        }
      }
      if (brk) {
        const q = ray.intersectObject(brk.P.s.m, false)[0];
        if (!q) return { k: "brkX" };
        const x = q.uv.x * brk.P.w,
          y = (1 - q.uv.y) * brk.P.h;
        if (inR(x, y, { x: brk.W - 2.9, y: 0.3, w: 2.8, h: 2.4 }))
          return { k: "brkX" };
        if (inR(x, y, brk.back)) return { k: "brkBack" };
        const i = brk.items.find((o) => inR(x, y, o.r));
        return i ? { k: "part", i } : { k: "still" };
      }
      lr.copy(ray.ray).applyMatrix4(inv.copy(table.matrixWorld).invert());
      pay[sel].forEach((p, i) => {
        if (cat && p.c !== cat) return;
        bx.min.set(p.x - 0.26, 0, p.z - 0.26);
        bx.max.set(p.x + 0.26, p.h, p.z + 0.26);
        if (lr.intersectBox(bx, hp))
          take(table.localToWorld(hp.clone()).distanceTo(cam.position), {
            k: "pay",
            i,
            p,
          });
      });
      if (
        lr.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 0), hp) &&
        Math.abs(hp.x) < TX &&
        Math.abs(hp.z) < 10.8
      )
        take(table.localToWorld(hp.clone()).distanceTo(cam.position), {
          k: "zoom",
          o: table,
        });
      {
        const q = ray.intersectObject(pSum.s.m, false)[0];
        if (q)
          take(q.distance - 0.3, {
            k: "sum",
            i: Math.max(
              0,
              Math.min(3, Math.floor((q.uv.x * SW - 0.3) / ((SW - 0.6) / 4))),
            ),
          });
      }
      for (const [b, k] of [
        [bPlay, "play"],
        [bBack, "back"],
        [bNext, "next"],
        [bNew, "new"],
        [bSnd, "snd"],
        [knob, "knob"],
      ]) {
        const q = ray.intersectObject(b, false)[0];
        if (q) take(q.distance - 0.5, { k });
      }
      const dk = ray.intersectObject(deck.m, false)[0];
      if (dk && dk.distance < bd) {
        const p = deckIn.worldToLocal(dk.point.clone()),
          i = Math.round(p.x / LANE + (NC - 1) / 2);
        if (p.z < 15.4 && cols[i] && D.cells[months[sel]][cols[i]])
          take(dk.distance, {
            k: "cat",
            c: cols[i],
            at: deckIn.localToWorld(new V3(laneX(i), -1, 12.2)),
          });
        else if (
          Math.abs(p.z - TR.z) < 1.1 &&
          p.x > TR.x0 - 0.6 &&
          p.x < TR.x1 + 0.6
        )
          take(dk.distance, { k: "track" });
        else take(dk.distance, { k: "zoom", o: deckG });
      }
      /* fingers are wider than the small pucks: take the nearest one */
      if (e.pointerType === "touch" && (!best || best.k === "zoom")) {
        let r = 24,
          k = null;
        for (const [b, n] of [
          [bPlay, "play"],
          [bBack, "back"],
          [bNext, "next"],
          [bNew, "new"],
          [bSnd, "snd"],
        ]) {
          b.getWorldPosition(hp).project(cam);
          const d = Math.hypot(
            (hp.x * 0.5 + 0.5) * innerWidth - e.clientX,
            (0.5 - hp.y * 0.5) * innerHeight - e.clientY,
          );
          if (d < r) {
            r = d;
            k = n;
          }
        }
        if (k) return { k };
      }
      for (const P of holder) {
        const q = ray.intersectObject(P.s.m, false)[0];
        if (!q || q.distance >= bd) continue;
        let b = { k: "zoom", o: P };
        const x = q.uv.x * P.w,
          y = (1 - q.uv.y) * P.h;
        if (P === pMonth && donut) {
          const X = x - DON.x,
            Y = DON.y - y,
            r = Math.hypot(X, Y);
          if (r < DON.R + 0.3 && r > 2) {
            let a = Math.atan2(Y, X);
            if (a > Math.PI / 2) a -= Math.PI * 2;
            const s = donut.arcs.find((z) => a <= z.from && a > z.to);
            if (s) b = { k: "pie", c: s.c, at: q.point };
          } else if (r <= 2) b = { k: "pie" };
        } else if (P === pBal && Math.hypot(x - 3.1, y - 10.3) < 2.3)
          b = { k: "pieBal" };
        else if (P === pList && future()) {
          if (ppu(P) > 15 && !(tall() && near !== P && ppu(P) < 20)) {
            if (y > 3.3 && y < 5.2 && x > 8.8) b = { k: "claimsT" };
            else {
              const i = Math.floor((y - LVR.y + 0.55) / LVR.h),
                j = Math.floor((x - LVR.x) / LVR.w);
              if (lvCols[i] && j >= 0 && j < 3)
                b = { k: "lev", c: lvCols[i], v: LVR.o[j] };
            }
          }
        } else if (P === pList) {
          b.list = true;
          if (ppu(P) > 15 && !(tall() && near !== P && ppu(P) < 20)) {
            const c = chips().find((o) => inR(x, y, o));
            if (c) b = { k: "chip", c, list: true };
            else if ((who || cat) && x > 10.3 && y < 2.5)
              b = { k: "listX", list: true };
            else if (y > LT && y < LT + LV) {
              const t = L[Math.floor((y - LT + scr) / LH)];
              if (t) b = { k: "row", t, list: true };
            }
          }
        } else if (P === pTrend && y > 1.5 && y < 5.9) {
          const i = Math.floor((x - 1.2) / mbStep);
          if (i >= 0 && i < months.length) b = { k: "month", i };
        }
        take(q.distance, b);
      }
      return best;
    }
    const trackTo = (e) => {
      aim(e);
      lr.copy(ray.ray).applyMatrix4(inv.copy(deckIn.matrixWorld).invert());
      if (lr.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 2.1), hp)) {
        const i = Math.max(
          0,
          Math.min(
            months.length - 1,
            Math.round(
              ((hp.x - TR.x0) / (TR.x1 - TR.x0)) * (months.length - 1),
            ),
          ),
        );
        if (i !== sel) go(i);
      }
    };
    let down = null,
      drag = false;
    listen(
      window,
      "pointerdown",
      (e) => {
        if (e.target !== canvas || e.pointerType === "touch") return;
        if (touched < 1e14) touched = performance.now();
        down = e.button === 0 && !e.shiftKey ? [e.clientX, e.clientY] : null;
        canvas.style.cursor = down ? "grabbing" : "move";
        if (!down) return;
        const h = hit(e);
        if (
          listStart(e, h) ||
          (det && ["still", "detX", "detAll"].includes(h?.k)) ||
          brk
        )
          ctl.enabled = false;
        if (h && (h.k === "knob" || h.k === "track")) {
          drag = true;
          ctl.enabled = false;
          stop();
          trackTo(e);
        }
      },
      true,
    );
    listen(window, "pointermove", (e) => {
      if (e.pointerType === "touch") return;
      if (drag) return trackTo(e);
      if (ld && e.buttons) {
        showTip(null);
        hov = null;
        return listMove(e);
      }
      if (e.target !== canvas || e.buttons) {
        hov = null;
        showTip(null);
        return;
      }
      hov = hit(e);
      canvas.style.cursor = !hov
        ? "grab"
        : hov.k === "zoom"
          ? near === hov.o
            ? "zoom-out"
            : "zoom-in"
          : "pointer";
      showTip(hov);
    });
    function act(h, touch) {
      const k = h?.k;
      if (k === "still") return;
      if (k === "detX") return closeDet();
      if (k === "detAll") {
        const t = det;
        closeDet();
        closeBrk();
        cat = null;
        who = { payee: t.pk, kind: t[5], name: title(t) };
        scope = "all";
        redraw();
        if (near !== pList) focus(pList);
        return;
      }
      if (k === "brkX") return closeBrk();
      if (k === "brkBack") return openBrk("month");
      if (k === "part") return h.i.go();
      if (!h && det) return closeDet();
      if (k === "menu") return openMenu();
      if (k === "flat") {
        banner("Opening Simple view", "The flat dashboard", "", 6);
        return flat();
      }
      if (k === "new") return strike();
      if (k === "snd") return setMute(!mute);
      if (k === "lev") return lever(h.c, h.v);
      if (k === "claimsT") {
        claimsOn = !claimsOn;
        return replan(-1);
      }
      if (future()) {
        if (k === "cat") return lever(h.c);
        if (k === "pay") return lever(h.p.c);
        if (k === "sum") return near === pMonth ? home() : focus(pMonth);
      }
      if (k === "pie") return openBrk("month");
      if (k === "pieBal") return openBrk("bal");
      if (k === "sum") return openBrk(SUM[h.i][3]);
      if (k === "row") return openDet(h.t, -1);
      if (k === "chip") {
        if (h.c.g === "scope") scope = h.c.v;
        else order = h.c.v;
        return buildList();
      }
      if (k === "listX") {
        who = null;
        cat = null;
        return redraw();
      }
      if (!h) {
        if (who) {
          who = null;
          buildList();
        }
        if (cat) pickCat(null);
        showTip(null);
        home();
      } else if (k === "play") toggle();
      else if (k === "back") step(-1);
      else if (k === "next") step(1);
      else if (k === "month") {
        stop();
        go(h.i);
      } else if (k === "cat") pickCat(h.c);
      else if (k === "pay") {
        openDet(h.p.t, h.p.x < 0 ? 1 : -1);
      } else if (k === "zoom") focus(h.o);
    }
    const loosen = () => {
      if (near) near = null;
      atHome = false;
      touched = performance.now();
    };
    listen(window, "pointerup", (e) => {
      if (e.pointerType === "touch") return;
      ctl.enabled = true;
      canvas.style.cursor = "grab";
      if (ld) {
        if (performance.now() - ld.t > 90) vel = 0;
        ld = null;
      }
      if (drag) {
        drag = false;
        return;
      }
      if (e.target !== canvas) return;
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6)
        return loosen();
      act(hit(e), false);
    });

    let ld = null;
    const listStart = (e, h) => {
      if (
        h?.list &&
        maxScr() > 0 &&
        ppu(pList) > 15 &&
        !(tall() && near !== pList && ppu(pList) < 20)
      ) {
        ld = { y: e.clientY, t: performance.now(), u: ppu(pList) };
        vel = 0;
        return true;
      }
      return false;
    };
    const listMove = (e) => {
      const d = (ld.y - e.clientY) / ld.u,
        n = performance.now();
      scr += d;
      vel = 0.6 * vel + 0.4 * (d / Math.max(0.008, (n - ld.t) / 1000));
      ld.y = e.clientY;
      ld.t = n;
      dirty = true;
    };
    /* touch: 1 finger selects, 2 pinch to zoom, swipe up or down to scroll
       (over the transactions it scrolls those) or sideways to turn, 3 pan */
    const off = new V3(),
      axis = new V3(),
      UP = new V3(0, 1, 0);
    const turnBy = (a) => {
      off.copy(cam.position).sub(ctl.target).applyAxisAngle(UP, a);
      cam.position.copy(ctl.target).add(off);
    };
    const panBy = (dx, dy) => {
      const u = (2 * TAN * cam.position.distanceTo(ctl.target)) / innerHeight;
      axis.setFromMatrixColumn(cam.matrix, 0).multiplyScalar(-dx * u);
      off
        .setFromMatrixColumn(cam.matrix, 1)
        .multiplyScalar(dy * u)
        .add(axis);
      cam.position.add(off);
      ctl.target.add(off);
    };
    /* scroll the whole view, keeping some of it on screen; false at the end */
    let glide = 0,
      flung = 0;
    const edge = (p, y) => {
      const m = p.s.m;
      m.geometry.computeBoundingBox();
      m.localToWorld(off.set(0, m.geometry.boundingBox[y].y, 0)).sub(cam.position);
      const far = off.dot(cam.getWorldDirection(axis));
      return far < 1
        ? null
        : innerHeight / 2 -
            (off.dot(axis.setFromMatrixColumn(cam.matrixWorld, 1)) / far) *
              (innerHeight / 2 / TAN);
    };
    const scrollBy = (dy) => {
      cam.updateMatrixWorld();
      const end = dy > 0 ? edge(pBal, "max") : edge(pSum, "min");
      let y = dy;
      if (end !== null)
        y =
          dy > 0
            ? Math.min(dy, Math.max(0, innerHeight * 0.45 - end))
            : Math.max(dy, Math.min(0, innerHeight * 0.45 - end));
      panBy(0, y);
      return y === dy;
    };
    /* pinch: whatever is under the fingers stays under them */
    const anchor = (x, y) => {
      aim({ clientX: x, clientY: y });
      const q = ray.intersectObjects(
        [...holder.map((h) => h.s.m), deck.m, pSum.s.m],
        false,
      )[0];
      let a = q ? q.point.clone() : null,
        d = q ? q.distance : 1e9;
      lr.copy(ray.ray).applyMatrix4(inv.copy(table.matrixWorld).invert());
      if (
        lr.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 0), hp) &&
        Math.abs(hp.x) < TX &&
        Math.abs(hp.z) < 10.8
      ) {
        const w = table.localToWorld(hp.clone());
        if (w.distanceTo(cam.position) < d) a = w;
      }
      if (!a) {
        cam.getWorldDirection(axis);
        a =
          ray.ray.intersectPlane(
            new THREE.Plane().setFromNormalAndCoplanarPoint(axis, ctl.target),
            new V3(),
          ) ?? ctl.target.clone();
      }
      return a;
    };
    const popUp = () => (brk ? brk.P : det ? pDet : null);
    function pinch(f, x, y, dx, dy, A) {
      const P = popUp();
      if (P) {
        const k = Math.min(5, Math.max(1, oz.k / f)),
          g = k / oz.k,
          cx = x - innerWidth / 2 - (P.bx ?? 0),
          cy = y - innerHeight / 2;
        oz.x = cx + (oz.x + dx - cx) * g;
        oz.y = cy + (oz.y + dy - cy) * g;
        oz.k = k;
        if (k < 1.02) oz.x = oz.y = 0;
        return;
      }
      const T = ctl.target,
        [hC, hT] = homeAt(),
        hD = hC.distanceTo(hT),
        d = cam.position.distanceTo(T),
        a = cam.position.distanceTo(A),
        top = Math.min(ctl.maxDistance, hD * 1.2);
      f = Math.max(f, ctl.minDistance / d, 5 / a);
      f = Math.min(f, Math.max(1, top / d));
      cam.position.sub(A).multiplyScalar(f).add(A);
      T.sub(A).multiplyScalar(f).add(A);
      cam.updateMatrixWorld();
      cam.getWorldDirection(axis);
      const u =
        (2 * TAN * Math.max(1, off.copy(A).sub(cam.position).dot(axis))) /
        innerHeight;
      axis.setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(-dx * u);
      off
        .setFromMatrixColumn(cam.matrixWorld, 1)
        .multiplyScalar(dy * u)
        .add(axis);
      cam.position.add(off);
      T.add(off);
      if (f > 1) {
        const k =
          Math.min(1, Math.max(0, (d * f) / hD - 0.6) / 0.4) *
          Math.min(1, (f - 1) * 5);
        off.copy(hT).sub(T).multiplyScalar(k);
        T.add(off);
        cam.position.add(off);
      }
    }
    const touches = new Map();
    let most = 0,
      ref = null,
      t0 = null,
      slid = false,
      g2 = null,
      moved = false,
      sel0 = 0;
    const pose = () => {
      const a = [...touches.values()],
        n = a.length,
        x = a.reduce((s, q) => s + q.x, 0) / n,
        y = a.reduce((s, q) => s + q.y, 0) / n;
      return {
        x,
        y,
        s:
          n > 1
            ? a.reduce((s, q) => s + Math.hypot(q.x - x, q.y - y), 0) / n
            : 0,
      };
    };
    const touch = (fn) => (e) => {
      if (
        e.pointerType !== "touch" ||
        (e.target !== canvas && !touches.has(e.pointerId))
      )
        return;
      e.stopImmediatePropagation();
      fn(e);
    };
    listen(
      window,
      "pointerdown",
      touch((e) => {
        if (e.isPrimary) touches.clear();
        if (!touches.size) {
          most = 0;
          slid = false;
          sel0 = sel;
        }
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        most = Math.max(most, touches.size);
        ref = pose();
        g2 = null;
        moved = false;
        fly = null;
        glide = 0;
        regrip();
        if (touches.size === 1) {
          t0 = [e.clientX, e.clientY];
          const h = hit(e);
          if (h && (h.k === "knob" || h.k === "track")) {
            drag = true;
            stop();
            trackTo(e);
          } else listStart(e, h);
        } else {
          ld = null;
          if (drag) {
            drag = false;
            if (sel !== sel0) go(sel0);
          }
          showTip(null);
          hov = null;
        }
      }),
      true,
    );
    listen(
      window,
      "pointermove",
      touch((e) => {
        const q = touches.get(e.pointerId);
        if (!q) return;
        q.x = e.clientX;
        q.y = e.clientY;
        if (most > 1) {
          moved = true;
          trail.push([e.timeStamp, pose().y]);
          if (trail.length > 24) trail.shift();
          return;
        }
        if (drag) return trackTo(e);
        if (Math.hypot(e.clientX - t0[0], e.clientY - t0[1]) > 9) slid = true;
        if (ld) {
          if (slid) listMove(e);
          return;
        }
        if (popUp() && oz.k > 1.02) {
          if (slid) {
            const n = pose();
            oz.x += n.x - ref.x;
            oz.y += n.y - ref.y;
            ref = n;
          }
          return;
        }
        if (slid) {
          const h = hit(e);
          hov =
            h?.k === "pay" ||
            h?.k === "month" ||
            h?.k === "cat" ||
            h?.k === "pie"
              ? h
              : null;
          showTip(hov);
        }
      }),
      true,
    );
    /* how fast the fingers were going when they let go, from their own
       reports, so a slowly drawn screen does not lose a flick */
    const trail = [];
    function speed(at) {
      const b = trail.at(-1),
        a = b && ([...trail].reverse().find((q) => b[0] - q[0] > 40) ?? trail[0]);
      return a && at - b[0] < 100 && b[0] - a[0] > 8 && b[0] - a[0] < 250
        ? ((b[1] - a[1]) / (b[0] - a[0])) * 1000
        : 0;
    }
    /* measure each finger's travel from here */
    function regrip() {
      trail.length = 0;
      for (const q of touches.values()) {
        q.x0 = q.x;
        q.y0 = q.y;
      }
    }
    /* run once a frame, when every finger has reported where it is */
    function gesture() {
      if (!moved || touches.size < 2 || touches.size < most) return;
      moved = false;
      const n = pose(),
        dx = n.x - ref.x,
        dy = n.y - ref.y;
      if (most > 2) {
        if (popUp() && oz.k > 1.02) {
          oz.x += dx;
          oz.y += dy;
        } else panBy(dx, dy);
        ref = n;
        loosen();
        return;
      }
      g2 ??= { m: null };
      if (!g2.m || g2.alone) {
        /* fingers never start together: wait until both have moved, or one has
           clearly moved alone. The same way is a swipe, anything else a pinch */
        const [a, b] = [...touches.values()].map((q) => [
            q.x - q.x0,
            q.y - q.y0,
          ]),
          la = Math.hypot(...a),
          lb = Math.hypot(...b),
          least = Math.min(la, lb),
          far = Math.max(la, lb),
          same = a[0] * b[0] + a[1] * b[1] > 0.5 * la * lb;
        if (!g2.m && (least < 5 ? far < 30 : far < 10)) return;
        if (least >= 5 && same && (!g2.alone || least > far * 0.4)) {
          const side = Math.abs(a[0] + b[0]) > Math.abs(a[1] + b[1]),
            list = () => {
              aim({ clientX: n.x, clientY: n.y });
              return ray.intersectObject(pList.s.m, false).length > 0;
            };
          g2.alone = false;
          g2.m = side
            ? "turn"
            : !popUp() && maxScr() > 0 && list()
              ? "list"
              : "scroll";
        } else if (!g2.m) {
          g2.m = "pinch";
          g2.alone = least < 5;
          g2.A = anchor(ref.x, ref.y);
        } else if (least >= 5 && !same) g2.alone = false;
        vel = 0;
      }
      if (g2.m === "pinch")
        pinch(Math.max(4, ref.s) / Math.max(4, n.s), n.x, n.y, dx, dy, g2.A);
      else if (popUp()) {
        if (oz.k > 1.02) {
          oz.x += dx;
          oz.y += dy;
        }
      } else if (g2.m === "turn") turnBy(-dx * 0.005);
      else if (g2.m === "list") {
        scr -= dy / ppu(pList);
        dirty = true;
      } else scrollBy(dy);
      ref = n;
      if (g2.m === "list") touched = performance.now();
      else loosen();
    }
    const lift = touch((e) => {
      gesture();
      if (!touches.delete(e.pointerId)) return;
      if (e.type === "pointerup" && !popUp()) {
        if (g2?.m === "list") vel = -speed(e.timeStamp) / ppu(pList);
        else if (g2?.m === "scroll") {
          glide = Math.max(-3000, Math.min(3000, speed(e.timeStamp)));
          flung = e.timeStamp;
        }
      }
      if (touches.size) {
        if (touches.size > 1) most = touches.size;
        regrip();
        ref = pose();
        g2 = null;
        moved = false;
        return;
      }
      /* the other finger stayed down: that was no flick */
      if (e.type !== "pointerup" || e.timeStamp - flung > 150) glide = 0;
      if (ld) {
        if (performance.now() - ld.t > 90) vel = 0;
        ld = null;
      }
      if (drag) drag = false;
      else if (most === 1 && !slid && e.type === "pointerup") act(hit(e), true);
      else touched = Math.max(touched, performance.now());
    });
    listen(window, "pointerup", lift, true);
    listen(window, "pointercancel", lift, true);
    for (const t of ["touchstart", "touchmove"])
      canvas.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    for (const t of ["gesturestart", "gesturechange", "gestureend"])
      listen(document, t, (e) => e.preventDefault(), { passive: false });
    for (const t of ["touchend", "touchcancel"])
      canvas.addEventListener(t, (e) => {
        if (!e.touches.length) touches.clear();
      });
    /* trackpad pinch arrives as ctrl + wheel */
    listen(
      window,
      "wheel",
      (e) => {
        if (e.target !== canvas || !e.ctrlKey || intro) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        fly = null;
        pinch(
          Math.exp(Math.max(-25, Math.min(25, e.deltaY)) * 0.01),
          e.clientX,
          e.clientY,
          0,
          0,
          anchor(e.clientX, e.clientY),
        );
        showTip(null);
        loosen();
      },
      { capture: true, passive: false },
    );
    listen(
      window,
      "wheel",
      (e) => {
        if (e.target !== canvas || e.ctrlKey) return;
        const h = hit(e);
        if (h?.list && ppu(pList) > 15) {
          e.preventDefault();
          e.stopImmediatePropagation();
          scr += (e.deltaMode ? e.deltaY * 30 : e.deltaY) * 0.022;
          vel = 0;
          dirty = true;
          showTip(null);
        }
      },
      { capture: true, passive: false },
    );
    canvas.addEventListener(
      "wheel",
      () => {
        fly = null;
        touched = performance.now();
      },
      { passive: true },
    );

    /* ---------- loop ---------- */
    let met0 = false,
      prev = 0,
      acc = 0,
      cnt = 0;
    const wp = new V3();
    function frame(now) {
      if (!prev) prev = now;
      if (!born && !intro) born = now;
      if (intro?.z && !born) born = now;
      const raw = (now - prev) / 1000,
        dt = Math.min(0.05, raw),
        age = calm ? 99 : intro && !intro.z ? 0 : (now - born) / 1000;
      prev = now;
      U.uT.value += calm ? 0 : dt;
      const k = calm ? 1 : 1 - Math.exp(-dt * 6),
        t = U.uT.value,
        ease = (a, b) => {
          const q = Math.min(1, Math.max(0, (age - a) / (b - a)));
          return 1 - Math.pow(1 - q, 3);
        };
      if (age > 3 && raw < 0.2) {
        acc += raw;
        if (++cnt === 90) {
          if (acc / 90 > 0.031 && res > 1) {
            res = Math.max(1, res - 0.25);
            size();
          }
          acc = cnt = 0;
        }
      }
      if (!calm && age > 2.6 && t > ripNext) {
        ripNext = t + 1.5 + Math.random() * 0.9;
        const q = weighted(live());
        if (q) {
          ripple(q.x, q.z, 0.55 + Math.min(0.7, q.h * 0.09));
          snd?.pulse(
            Math.round((q.ci / Math.max(1, NC - 1)) * 10),
            q.x / 18,
            Math.min(1, q.h / 9),
          );
        }
      }
      holder.forEach((p, i) => {
        const a = ease(0, 0.45),
          g = ease(0, 0.9),
          b = near === p || calm ? 0 : Math.min(1, age);
        p.s.m.material.opacity = a;
        for (const o of p.i.children)
          if (o.isGroup) o.scale.setScalar(Math.max(0.001, g));
        p.i.position.set(0, Math.sin(t * 0.55 + i * 1.7) * 0.14 * b, 0);
      });
      deck.m.material.opacity = pSum.s.m.material.opacity = ease(0, 0.45);
      const up = ease(0.05, 1.3);
      if (intro) runIntro(dt);
      else if (!met0 && !calm && age > 2.2) {
        met0 = true;
        if (
          now - touched > 1000 &&
          sel === LAND &&
          !det &&
          !brk &&
          !near &&
          (NEWS.fresh || !again)
        )
          strike();
      }
      runMets(dt);
      const P = pay[sel];
      slot.forEach((s, i) => {
        const p = P[i];
        if (p) {
          if (s.h < 0.02) {
            s.x = p.x;
            s.z = p.z;
          }
          s.x += (p.x - s.x) * k;
          s.z += (p.z - s.z) * k;
          s.h += (p.h * up * (p.hold ? 0 : 1) - s.h) * k * (p.hold ? 3 : 1);
        } else s.h += -s.h * k;
        const f = !p ? 1 : cat && p.c !== cat ? 0.13 : 1;
        s.l += (f - s.l) * k;
        s.p +=
          ((p &&
          (hov?.k === "pay" ? hov.p.t : hov?.k === "row" ? hov.t : det) === p.t
            ? 1
            : 0) -
            s.p) *
          Math.min(1, k * 2.5);
        pb.a.array.set([s.x, 0.05, s.z, s.h], i * 4);
        pb.b.array.set(
          [
            (s.x + HALF) / (HALF * 2),
            0.46,
            s.l * (1 + s.p),
            p?.ghost ? -1 : s.p,
          ],
          i * 4,
        );
      });
      pb.a.needsUpdate = pb.b.needsUpdate = true;
      months.forEach((m, i) => {
        const on = i === sel,
          hv = hov?.k === "month" && hov.i === i;
        mbH[i] += ((spent[i] / maxSpent) * MB.h * up - mbH[i]) * k;
        mb.a.array.set([MB.x0 + (i + 0.5) * mbStep, MB.y, 0.45, mbH[i]], i * 4);
        mb.b.array.set(
          [
            1 - Math.pow(spent[i] / maxSpent, 0.8),
            mbStep * 0.62,
            on ? 1.9 : hv ? 1.5 : 0.95,
            i >= H ? -1 : on ? 1 : 0,
          ],
          i * 4,
        );
      });
      mb.a.needsUpdate = mb.b.needsUpdate = true;
      for (let i = 0; i < tCur.length; i++)
        tCur[i] += (tGoal[i] * up - tCur[i]) * k;
      tg.attributes.ht.needsUpdate = true;
      cols.forEach((c, i) => {
        const g = gems[i],
          v = D.cells[months[sel]][c]?.total ?? 0,
          a = v ? Math.min(1.3, 0.35 + Math.sqrt(v) * 0.0085) : 0.001,
          f = cat && c !== cat ? 0.25 : 1;
        g.s += (a - g.s) * k;
        g.scale.setScalar(Math.max(0.001, g.s));
        g.rotation.y = t * 0.35 + i;
        g.position.y = -1.75 + g.s * 0.62 + Math.sin(t * 1.1 + i) * 0.07;
        g.material.uniforms.k.value = f;
        const q = pipes[i];
        q.w += ((v ? 0.035 + Math.sqrt(v) * 0.0011 : 0) * f * up - q.w) * k;
        q.material.uniforms.uW.value = q.w;
      });
      {
        const v = D.income[months[sel]] ?? 0;
        pipeIn.w +=
          ((v ? 0.03 + Math.sqrt(v) * 0.0009 : 0) * up - pipeIn.w) * k;
        pipeIn.material.uniforms.uW.value = pipeIn.w;
      }
      knob.position.x += (trX(sel) - knob.position.x) * Math.min(1, k * 2);
      if (fly) {
        fly.k = Math.min(1, fly.k + dt / 1.05);
        const e = fly.k < 0.5 ? 4 * fly.k ** 3 : 1 - (-2 * fly.k + 2) ** 3 / 2;
        cam.position.lerpVectors(fly.p0, fly.p, e);
        ctl.target.lerpVectors(fly.t0, fly.t, e);
        if (fly.k === 1) fly = null;
      } else if (!calm && !drag && !near && now - touched > 5000) {
        const a = Math.cos(now * 0.00022) * 0.014 * dt,
          ox = cam.position.x - ctl.target.x,
          oz = cam.position.z - ctl.target.z;
        cam.position.x = ctl.target.x + ox * Math.cos(a) - oz * Math.sin(a);
        cam.position.z = ctl.target.z + ox * Math.sin(a) + oz * Math.cos(a);
      }
      if (Math.abs(vel) > 0.05 && !ld) {
        scr += vel * dt;
        vel *= Math.exp(-dt * 3.2);
        dirty = true;
        if (scr <= 0 || scr >= maxScr()) vel = 0;
      }
      if (dirty) drawList();
      for (const P of [det && pDet, brk?.P])
        if (P) {
          P.a += (1 - P.a) * (calm ? 1 : 1 - Math.exp(-dt * 7));
          P.i.scale.set(0.75 + 0.25 * P.a, Math.max(0.02, P.a), 1);
          P.s.m.material.opacity = Math.min(1, P.a * 1.3);
        }
      if (det) {
        months.slice(0, H).forEach((m, i) => {
          dH[i] += (dG[i] * pDet.a - dH[i]) * k;
          dB.a.array.set(
            [pDet.x(1) + ((i + 0.5) * 15) / H, pDet.y(15.6), 0.25, dH[i]],
            i * 4,
          );
          dB.b.array.set(
            [
              det[5] === 0 ? tint(det.lane) : det[5] === 1 ? 2 : 1,
              0.24,
              det.m === m ? 1.9 : 0.95,
              det.m === m ? 0.7 : 0,
            ],
            i * 4,
          );
        });
        dB.a.needsUpdate = dB.b.needsUpdate = true;
      }
      if (brk) {
        brk.veil.material.opacity = 0.62 * brk.P.a;
        const e = Math.min(1, brk.P.a * 1.02),
          q = e * e * (3 - 2 * e);
        brk.rings.forEach((g, i) => {
          if (brk.kind === "menu") g.rotation.y = calm ? 0.6 : t * 0.8 + i;
          g.position.lerpVectors(g.from_, g.to, q);
          g.scale.setScalar(1 + (1 - q) * 2.2);
        });
      }
      {
        const h = hov?.k === "sum" ? hov.i : -1;
        if (h !== sumH) drawSum(h);
      }
      gesture();
      if (Math.abs(glide) > 12 && !touches.size) {
        if (!scrollBy(glide * dt)) glide = 0;
        glide *= Math.exp(-dt * 3.6);
        touched = now;
      }
      settle();
      ctl.update();
      {
        const T = ctl.target,
          x = Math.min(34, Math.max(-34, T.x)),
          y = Math.min(44, Math.max(-9, T.y)),
          z = Math.min(24, Math.max(-22, T.z));
        if (x !== T.x || y !== T.y || z !== T.z) {
          off.set(x - T.x, y - T.y, z - T.z);
          T.add(off);
          cam.position.add(off);
        }
      }
      if (brk) place(brk.P);
      if (det) place(pDet);
      if (det && det[5] === 0) {
        const b = pay[sel].find((q) => q.t === det);
        link.visible = !!b && !brk;
        if (b) {
          const A = table.localToWorld(new V3(b.x, b.h, b.z)),
            Z = pDet.i.localToWorld(
              new V3((pDet.side < 0 ? 1 : -1) * pDet.w * 0.5, -2, 0),
            ),
            M = A.clone().lerp(Z, 0.5);
          M.y += 2.5;
          const q = linkG.attributes.position;
          for (let i = 0; i < 40; i++) {
            const f = (i / 39) * Math.min(1, pDet.a * 1.05),
              g = 1 - f;
            q.setXYZ(
              i,
              g * g * A.x + 2 * g * f * M.x + f * f * Z.x,
              g * g * A.y + 2 * g * f * M.y + f * f * Z.y,
              g * g * A.z + 2 * g * f * M.z + f * f * Z.z,
            );
          }
          q.needsUpdate = true;
          link.material.color.copy(ramp(tint(det.lane))).multiplyScalar(1.6);
        }
      }
      holdNav(t);
      if (tip.visible) {
        const u =
            (2 * TAN * tip.getWorldPosition(wp).distanceTo(cam.position)) /
            innerHeight,
          w = Math.min(290, innerWidth * 0.7) * u;
        tip.scale.set(w, (w * 3.7) / 12, 1);
        const W = w / u,
          H = (W * 3.7) / 12;
        wp.project(cam);
        const sx = (wp.x * 0.5 + 0.5) * innerWidth,
          sy = (-wp.y * 0.5 + 0.5) * innerHeight,
          l = Math.max(8, Math.min(innerWidth - W - 8, sx - W / 2));
        tip.center.set((sx - l) / W, sy - H * 1.12 < 8 ? 1.12 : -0.12);
      }
      const sx = shake > 0.004 ? (Math.random() - 0.5) * shake : 0,
        sy = shake > 0.004 ? (Math.random() - 0.5) * shake : 0;
      cam.position.x += sx;
      cam.position.y += sy;
      renderer.setRenderTarget(backRT);
      renderer.render(back, cam);
      renderer.setRenderTarget(null);
      composer.render();
      cam.position.x -= sx;
      cam.position.y -= sy;
      raf = requestAnimationFrame(tick);
    }
    function tick(now) {
      try {
        frame(now);
      } catch (e) {
        die(e);
      }
    }
    if (process.env.NODE_ENV !== "production")
      window.__c = {
        get oz() {
          return oz;
        },
        scrOf: (o, x, y, z) => {
          const v = new V3(x, y, z);
          o.updateWorldMatrix(true, false);
          cam.updateMatrixWorld();
          v.applyMatrix4(o.matrixWorld).project(cam);
          return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
        },
        strike,
        begin,
        snapNow,
        lever,
        makeSound,
        NEWS,
        H,
        typ,
        inPay,
        inOther,
        cashAt,
        runsOut,
        loanEnd,
        loanAt,
        outNow,
        pucks: { bNew, bSnd, bPlay, bNext, knob },
        mets: () => mets.length,
        intro: () => intro && { a: intro.a, g: intro.g, z: intro.z },
        setClaims: (v) => {
          claimsOn = v;
          replan(-1);
        },
        SUM,
        pSum,
        sumX,
        openDet,
        openBrk,
        closeBrk,
        closeDet,
        hit,
        pDet,
        L: () => ({
          n: L.length,
          sub: Lsub,
          scr: +scr.toFixed(2),
          scope,
          order,
          who: who?.name ?? null,
          det: det && title(det),
          same: same.length,
          brk: brk && [brk.kind, brk.items.length],
        }),
        brkP: () => brk,
        scene,
        composer,
        renderer,
        rt,
        setRes: (v) => {
          res = v;
          size();
        },
        go,
        pickCat,
        home,
        focus,
        months,
        pay,
        cols,
        ctl,
        cam,
        deckIn,
        table,
        pTrend,
        pList,
        pBal,
        pMonth,
        MB,
        mbStep,
        trX,
        TR,
        laneX,
        V3,
        U,
        st: () => ({
          dist: +cam.position.distanceTo(ctl.target).toFixed(2),
          tgt: ctl.target.toArray().map((v) => +v.toFixed(2)),
          az: +ctl.getAzimuthalAngle().toFixed(3),
          touches: touches.size,
          sel,
          cat,
          near:
            near &&
            (near === table
              ? "table"
              : near === deckG
                ? "deck"
                : holder.indexOf(near)),
          res,
          playing: !!timer,
          tip: tipK,
        }),
      };
    size();
    arrange();
    {
      const [p, t] = homeAt();
      ctl.target.copy(t);
      cam.position.copy(p);
    }
    drawBal();
    go(LAND);
    knob.position.x = trX(sel);
    if (!calm && !again) makeIntro();
    raf = requestAnimationFrame(tick);
  })().catch(die);
  return dispose;
}
