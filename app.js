(() => {
  'use strict';

  // =========================================================================
  // 1. PROCESS STATE & PHYSICS ENGINE
  // =========================================================================
  const DEFAULTS = {
    stage: 'scanner',
    running: true,
    sfx: true,
    dose: 36,       // mJ/cm^2 (optimal 32-40, danger <22 or >50)
    defocus: 0,     // nm (optimal -15..15, danger |defocus| >= 35)
    overlay: 1.2,   // nm (optimal < 2.5, danger >= 5.5)
    spinRpm: 3000,  // rpm
    laserKw: 30,    // kW CO2 drive laser
    etchPower: 650, // W ICP plasma power
    implantKev: 45  // keV ion energy
  };

  const state = { ...DEFAULTS, time: 0, demoPlaying: false, demoTimer: 0 };

  function computeMetrics() {
    const doseErr = Math.abs(state.dose - 36);
    const defocusErr = Math.abs(state.defocus);
    const overlayErr = Math.max(0, state.overlay - 1.5);
    const spinErr = Math.abs(state.spinRpm - 3000) / 1000;
    const etchErr = Math.abs(state.etchPower - 650) / 150;

    let cd = 3.0 - (state.dose - 36) * 0.045 + (defocusErr * 0.014);
    cd = Math.max(1.2, Math.min(7.5, cd));

    let penalty = 0;
    if (doseErr > 6) penalty += Math.pow(doseErr - 6, 1.55) * 1.45;
    if (defocusErr > 15) penalty += Math.pow(defocusErr - 15, 1.38) * 0.85;
    if (overlayErr > 1.2) penalty += Math.pow(overlayErr - 1.2, 1.7) * 3.8;
    penalty += spinErr * 2.2 + etchErr * 1.8;

    const yieldPct = Math.max(4.2, Math.min(99.2, 98.4 - penalty));

    let alert = null;
    if (state.dose >= 50) {
      alert = {
        level: 'danger',
        title: '⚠ 曝光过量 · 光刻胶线条倒塌/烧蚀',
        body: `当前剂量 ${state.dose} mJ/cm² ≥ 50 mJ/cm²：二次电子散射加剧，3nm 栅极线条发生坍塌与桥接，晶圆良率骤降至 ${yieldPct.toFixed(1)}%！`
      };
    } else if (state.dose <= 22) {
      alert = {
        level: 'danger',
        title: '⚠ 曝光不足 · 图形未开槽/断路',
        body: `当前剂量 ${state.dose} mJ/cm² ≤ 22 mJ/cm²：光酸产率不足，显影后残留胶膜堵塞沟槽，芯片大面积断路报废。`
      };
    } else if (Math.abs(state.defocus) >= 35) {
      alert = {
        level: 'danger',
        title: '⚠ 严重离焦 · 边缘模糊桥接',
        body: `焦距偏移 ${state.defocus > 0 ? '+' : ''}${state.defocus} nm 超出焦深 DOF（±30 nm），纳米线条边缘粗糙度激增，相邻电路短路。`
      };
    } else if (state.overlay >= 5.5) {
      alert = {
        level: 'danger',
        title: '⚠ 套刻错位 · 多层互连短路',
        body: `层间套刻误差 ${state.overlay.toFixed(1)} nm 超过 3nm 节点容差（< 2.5 nm），通孔偏离下层金属线，良率暴跌。`
      };
    } else if (yieldPct < 80) {
      alert = {
        level: 'warn',
        title: '△ 接近工艺窗口边界',
        body: '当前参数组合已逼近良率悬崖，建议将剂量控制在 32~40 mJ/cm²、离焦 ±15 nm 内、套刻 < 2.5 nm。'
      };
    }
    return { cd, yieldPct, alert };
  }

  // =========================================================================
  // 2. STATION DEFINITIONS
  // =========================================================================
  const STATIONS = {
    overview: {
      name: '◎ 全景 · EUV 晶圆产线',
      subtitle: '300mm 先进制程超净间全线联动',
      desc: 'ISO Class 1 超净间内七大精密机台串联：硅片经旋涂光刻胶后进入真空 EUV 光刻机，由 13.5nm 极紫外光经多层布拉格反射镜缩印电路，再经显影、ICP 刻蚀与离子注入制成 3nm 芯片。',
      microTitle: '微观过程 · 芯片分层制造总览',
      microScale: '比例尺 15 nm',
      microLegend: '光刻定义纳米图形 → 刻蚀雕刻三维鳍片 → 离子注入赋予半导体电性',
      formula: `<div class="f-eq">R = k₁ · λ / NA   (瑞利判据)</div>
<div class="f-note">λ = 13.5 nm · NA = 0.33 (High-NA 0.55)</div>
<div class="f-eq">DOF = k₂ · λ / NA²</div>
<div class="f-note">极短波长换来极限分辨率，但焦深被压缩至 ±30 nm</div>`,
      camPos: [15.5, 11.2, 18.2],
      camTarget: [0.5, 2.3, 0.0],
      controls: ['dose', 'defocus', 'overlay']
    },
    coater: {
      name: '◎ 涂胶旋涂机',
      subtitle: '光刻胶高速旋涂 · 膜厚均一化',
      desc: '真空机械臂将 300mm 单晶硅片定位于高速吸盘，精密喷嘴滴加 EUV 化学放大光刻胶，以 3000 RPM 离心甩平至约 30 nm 均匀纳米膜，误差控制在 ±0.5 nm 以内。',
      microTitle: '微观过程 · 离心旋涂成膜',
      microScale: '膜厚 ~30 nm',
      microLegend: '高速离心力与表面张力平衡，使光刻胶厚度误差控制在 ±0.5 nm 内',
      formula: `<div class="f-eq">h ∝ η / √ω   (旋涂厚度定律)</div>
<div class="f-note">转速 ω 越高膜越薄；过厚易倒塌，过薄抗刻蚀不足</div>`,
      camPos: [-11.8, 4.9, 7.2],
      camTarget: [-10.4, 2.1, 0.2],
      controls: ['spinRpm', 'dose']
    },
    source: {
      name: '◎ EUV 极紫外光源',
      subtitle: '锡液滴激光等离子体 (LPP)',
      desc: '超高真空腔内每秒喷射 50,000 颗直径 30 μm 的液态锡滴，高功率 CO₂ 激光双脉冲精准轰击每一颗锡滴，瞬间气化出 50 万度高温等离子体，经多层收集镜汇聚 13.5 nm 极紫外光。',
      microTitle: '微观过程 · 双脉冲轰击锡液滴',
      microScale: '锡滴 30 μm',
      microLegend: '预脉冲将锡滴拍扁成薄饼 → 主脉冲轰击产生 13.5nm EUV 等离子体',
      formula: `<div class="f-eq">Sn(l) + CO₂ Laser → Sn⁸⁺~Sn¹⁴⁺ + hν(13.5 nm)</div>
<div class="f-note">每秒 50,000 次精准击打，相当于百米外击中飞行中的发丝</div>`,
      camPos: [-5.2, 4.6, 7.6],
      camTarget: [-5.6, 2.4, -1.5],
      controls: ['laserKw', 'dose']
    },
    optics: {
      name: '◎ 蔡司反射镜组',
      subtitle: 'Mo/Si 40 层布拉格反射镜 · 4:1 缩印',
      desc: '13.5 nm 极紫外光会被空气与任何玻璃透镜瞬间吸收！整机抽至超高真空，改用十余面 40 层钼/硅交替镀膜的超光滑反射镜，将掩膜板电路 4:1 缩小投影至晶圆。',
      microTitle: '微观过程 · Mo/Si 布拉格反射',
      microScale: '周期 6.9 nm',
      microLegend: '40 层相干叠加使单镜反射率达 ~70%，面形光滑度若放大至国土仅起伏发丝高度',
      formula: `<div class="f-eq">2d · sinθ = mλ   (布拉格反射条件)</div>
<div class="f-note">每面镜子损失 ~30% 光强，10 面镜后到达晶圆的光不足 2%</div>`,
      camPos: [-1.4, 7.2, 8.2],
      camTarget: [-0.4, 4.5, -0.2],
      controls: ['defocus', 'dose']
    },
    scanner: {
      name: '◎ 晶圆曝光机',
      subtitle: '双工件台磁悬浮 · 步进扫描曝光',
      desc: '磁悬浮双工件台配合激光干涉仪以亚纳米精度同步扫描晶圆与掩膜板。拖动下方曝光剂量、离焦或套刻误差：一旦越过 50 mJ/cm² 或焦深边界，3nm 线条立刻倒塌桥接！',
      microTitle: '微观过程 · 光刻胶分子断键',
      microScale: '线宽 3.0 nm',
      microLegend: 'EUV 单光子(92 eV)电离产生二次电子与光酸，精准切开曝光区高分子链',
      formula: `<div class="f-eq">E = hc / λ ≈ 91.8 eV (极紫外单光子能量)</div>
<div class="f-note">安全窗口：剂量 32~40 mJ/cm² · 离焦 ±15 nm · 套刻 <2.5 nm</div>`,
      camPos: [0.6, 4.3, 7.6],
      camTarget: [-0.4, 2.1, 0.4],
      controls: ['dose', 'defocus', 'overlay']
    },
    developer: {
      name: '◎ 显影烘烤台',
      subtitle: '曝光后烘烤 (PEB) 与 TMAH 显影',
      desc: '曝光后的晶圆先经精密热板烘烤扩散光酸，再由多喷嘴横梁喷淋 TMAH 碱性显影液。正性光刻胶中见光断键的区域被迅速溶解冲走，显露清晰的三维纳米保护掩膜。',
      microTitle: '微观过程 · 显影液选择性溶解',
      microScale: '沟槽 3.0 nm',
      microLegend: '曝光区聚合物极性改变被 TMAH 溶解除去，未曝光区完整保留',
      formula: `<div class="f-eq">R-COOH + OH⁻(TMAH) → R-COO⁻(可溶) + H₂O</div>
<div class="f-note">显影后若剂量异常，此处直接暴露桥接粘连或线条倒塌</div>`,
      camPos: [5.5, 4.6, 7.2],
      camTarget: [4.8, 2.1, 0.3],
      controls: ['dose', 'defocus']
    },
    etcher: {
      name: '◎ 等离子刻蚀机',
      subtitle: '电感耦合等离子体 (ICP) 各向异性刻蚀',
      desc: '石英腔室通入含氟/氯工艺气体并由射频螺旋线圈激发高密度青紫色等离子体。高能离子在偏压电场加速下垂直轰击硅片，像纳米微雕刀般刻出深而笔直的沟槽与鳍片。',
      microTitle: '微观过程 · 垂直等离子体轰击',
      microScale: '深宽比 10:1',
      microLegend: 'CFₓ/Cl⁺ 离子垂直轰击裸露 Si，侧壁钝化保护，确保沟槽笔直不钻蚀',
      formula: `<div class="f-eq">Si(s) + 4F*(plasma) → SiF₄(g)↑</div>
<div class="f-note">射频功率过高易损伤栅氧，过低导致刻蚀不彻底</div>`,
      camPos: [10.0, 4.9, 7.4],
      camTarget: [9.2, 2.3, 0.2],
      controls: ['etchPower', 'dose']
    },
    implanter: {
      name: '◎ 离子注入机',
      subtitle: '质量分析磁铁 · 高能粒子束掺杂',
      desc: '高能加速器将硼(B⁺)或磷(P⁺)离子经 90° 质量分析磁铁纯化后加速至数万电子伏特，精准注入硅晶格形成源/漏区，随后退火激活并完成 300mm 晶圆良率终检。',
      microTitle: '微观过程 · 掺杂离子嵌入晶格',
      microScale: '结深 12 nm',
      microLegend: '高能 B⁺/P⁺ 穿透栅极两侧形成源/漏区，最终构成数十亿个 3nm 晶体管',
      formula: `<div class="f-eq">Rp = f(E_ion, M_ion)   (投影射程)</div>
<div class="f-note">注入能量决定结深，最终良率由前道光刻与刻蚀共同决定</div>`,
      camPos: [14.8, 4.8, 7.5],
      camTarget: [13.7, 2.2, 0.2],
      controls: ['implantKev', 'overlay']
    }
  };

  const CONTROL_SPECS = {
    dose: { label: '曝光剂量', unit: ' mJ/cm²', min: 12, max: 64, step: 1, safe: '最佳 32~40', dangerFn: v => v >= 50 || v <= 22 },
    defocus: { label: '离焦偏移', unit: ' nm', min: -55, max: 55, step: 1, safe: '焦深 ±30', dangerFn: v => Math.abs(v) >= 35 },
    overlay: { label: '套刻误差', unit: ' nm', min: 0.4, max: 9.0, step: 0.2, safe: '容差 <2.5', dangerFn: v => v >= 5.5 },
    spinRpm: { label: '旋涂转速', unit: ' RPM', min: 1500, max: 4800, step: 100, safe: '最佳 3000', dangerFn: v => v < 2000 || v > 4200 },
    laserKw: { label: 'CO₂ 激光功率', unit: ' kW', min: 12, max: 45, step: 1, safe: '最佳 30 kW', dangerFn: v => v < 18 || v > 40 },
    etchPower: { label: '等离子功率', unit: ' W', min: 350, max: 950, step: 10, safe: '最佳 650 W', dangerFn: v => v < 450 || v > 850 },
    implantKev: { label: '注入能量', unit: ' keV', min: 15, max: 85, step: 1, safe: '最佳 45 keV', dangerFn: v => v > 72 }
  };

  // =========================================================================
  // 3. WEB AUDIO SYNTHESIZED SCI-FI SFX
  // =========================================================================
  let audioCtx = null;
  let lastAlarmBeep = 0;

  function ensureAudio() {
    if (!state.sfx) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playClickSfx(freq = 560) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.5, ctx.currentTime + 0.07);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  }

  function playAlarmSfx() {
    const now = performance.now();
    if (now - lastAlarmBeep < 900) return;
    lastAlarmBeep = now;
    const ctx = ensureAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(780, ctx.currentTime);
    osc.frequency.setValueAtTime(520, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  }

  // =========================================================================
  // 4. THREE.JS HIGH-TECH CLEANROOM ENGINE + PMREM + PROCEDURAL TEXTURES
  // =========================================================================
  const canvas = document.getElementById('webgl-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060b14);
  scene.fog = new THREE.FogExp2(0x060b14, 0.022);

  const camera = new THREE.PerspectiveCamera(39, 16 / 9, 0.1, 140);

  // Procedural PMREM Studio Environment for crisp metallic & mirror reflections
  (function buildEnvMap() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x08101e);
    const panelGeo = new THREE.PlaneGeometry(16, 4);
    const topPanel1 = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xe0f2fe, side: THREE.DoubleSide }));
    topPanel1.position.set(0, 10, -4); topPanel1.rotation.x = Math.PI / 2;
    const topPanel2 = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide }));
    topPanel2.position.set(0, 10, 6); topPanel2.rotation.x = Math.PI / 2;
    const sidePanelL = new THREE.Mesh(new THREE.PlaneGeometry(18, 6), new THREE.MeshBasicMaterial({ color: 0x7c3aed, side: THREE.DoubleSide }));
    sidePanelL.position.set(-14, 3, 0); sidePanelL.rotation.y = Math.PI / 2;
    const sidePanelR = new THREE.Mesh(new THREE.PlaneGeometry(18, 6), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, side: THREE.DoubleSide }));
    sidePanelR.position.set(14, 3, 0); sidePanelR.rotation.y = -Math.PI / 2;
    envScene.add(topPanel1, topPanel2, sidePanelL, sidePanelR);
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  })();

  // Procedural Textures
  function makeFloorTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0d1524';
    ctx.fillRect(0, 0, 256, 256);
    // Raised cleanroom tile seam
    ctx.strokeStyle = '#1e2e47';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 252, 252);
    // Perforated airflow dots
    ctx.fillStyle = '#070c16';
    for (let y = 24; y < 240; y += 26) {
      for (let x = 24; x < 240; x += 26) {
        ctx.beginPath(); ctx.arc(x, y, 4.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Subtle cyan tech corner tick
    ctx.fillStyle = 'rgba(56,189,248,0.28)';
    ctx.fillRect(4, 4, 14, 3); ctx.fillRect(4, 4, 3, 14);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 12);
    tex.anisotropy = 8;
    return tex;
  }

  function makeWaferTexture() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.32, '#1d4ed8');
    grad.addColorStop(0.55, '#6d28d9');
    grad.addColorStop(0.78, '#0284c7');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    // Die grid
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 32) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    // Micro-circuit sub-blocks inside dies
    ctx.fillStyle = 'rgba(125, 211, 252, 0.22)';
    for (let y = 4; y < 512; y += 32) {
      for (let x = 4; x < 512; x += 32) {
        ctx.fillRect(x, y, 11, 22);
        ctx.fillRect(x + 14, y + 6, 10, 16);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 8;
    return tex;
  }

  function makePanelTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1b2638';
    ctx.fillRect(0, 0, 256, 256);
    // Brushed horizontal grain
    for (let y = 0; y < 256; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, y, 256, 1);
    }
    // Panel seams & bolts
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 240, 240);
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(12, 12, 232, 232);
    // Vent louvers
    ctx.fillStyle = '#0a101d';
    for (let i = 0; i < 6; i++) ctx.fillRect(36, 175 + i * 10, 184, 5);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeGlowSpriteTexture(innerColor, midColor) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    g.addColorStop(0, innerColor);
    g.addColorStop(0.28, midColor);
    g.addColorStop(0.65, 'rgba(124, 58, 237, 0.14)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  const texFloor = makeFloorTexture();
  const texWafer = makeWaferTexture();
  const texPanel = makePanelTexture();
  const texGlowViolet = makeGlowSpriteTexture('rgba(255,255,255,1)', 'rgba(192,132,252,0.85)');
  const texGlowCyan = makeGlowSpriteTexture('rgba(255,255,255,1)', 'rgba(56,189,248,0.8)');
  const texGlowRed = makeGlowSpriteTexture('rgba(255,240,240,1)', 'rgba(244,63,94,0.85)');

  // Cinematic Cleanroom Lighting
  const hemiLight = new THREE.HemisphereLight(0xcbe8ff, 0x0b1222, 0.72);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.35);
  keyLight.position.set(14, 24, 16);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 65;
  const sd = 22;
  keyLight.shadow.camera.left = -sd; keyLight.shadow.camera.right = sd;
  keyLight.shadow.camera.top = sd; keyLight.shadow.camera.bottom = -sd;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimCyan = new THREE.DirectionalLight(0x38bdf8, 0.75);
  rimCyan.position.set(-16, 12, -12);
  scene.add(rimCyan);

  const rimViolet = new THREE.PointLight(0xa855f7, 3.2, 16);
  rimViolet.position.set(-0.4, 4.4, 0.6);
  scene.add(rimViolet);

  const sourcePointLight = new THREE.PointLight(0xc084fc, 2.4, 10);
  sourcePointLight.position.set(-5.6, 2.6, -1.2);
  scene.add(sourcePointLight);

  const etcherPointLight = new THREE.PointLight(0x38bdf8, 2.2, 10);
  etcherPointLight.position.set(9.2, 2.7, 0.4);
  scene.add(etcherPointLight);

  const alarmLight = new THREE.PointLight(0xff1e42, 0, 18);
  alarmLight.position.set(-0.4, 6.4, 1.8);
  scene.add(alarmLight);

  // High-Precision PBR Materials
  const matTitanium = new THREE.MeshStandardMaterial({ color: 0x1e293b, map: texPanel, roughness: 0.34, metalness: 0.72 });
  const matCleanWhite = new THREE.MeshStandardMaterial({ color: 0xdbe5f2, roughness: 0.24, metalness: 0.22 });
  const matDarkAlloy = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.32, metalness: 0.82 });
  const matChrome = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.12, metalness: 0.96 });
  const matCopper = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.22, metalness: 0.92 });
  const matGoldMirror = new THREE.MeshStandardMaterial({
    color: 0xfde68a, emissive: 0x6d28d9, emissiveIntensity: 0.22, roughness: 0.05, metalness: 0.98
  });
  const matCyanGlow = new THREE.MeshStandardMaterial({
    color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.1
  });
  const matVioletGlow = new THREE.MeshStandardMaterial({
    color: 0xd8b4fe, emissive: 0x9333ea, emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.1
  });
  const matGlass = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd, transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.12
  });
  const matWafer = new THREE.MeshStandardMaterial({
    map: texWafer, roughness: 0.14, metalness: 0.88, emissive: 0x1e3a8a, emissiveIntensity: 0.25
  });
  const matWaferActive = new THREE.MeshStandardMaterial({
    map: texWafer, roughness: 0.12, metalness: 0.88, emissive: 0x6d28d9, emissiveIntensity: 0.52
  });
  const matEuvCore = new THREE.MeshBasicMaterial({
    color: 0xf3e8ff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const matEuvHalo = new THREE.MeshBasicMaterial({
    color: 0x9333ea, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const matLaserCore = new THREE.MeshBasicMaterial({
    color: 0xffe4e6, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const matLaserHalo = new THREE.MeshBasicMaterial({
    color: 0xf43f5e, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const matPlasmaGlow = new THREE.MeshBasicMaterial({
    color: 0x38bdf8, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const matAlarmBeacon = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 1.4 });

  // Helper: Volumetric dual-layer energy beam
  function makeVolumetricBeam(p1, p2, coreR, haloR, coreMat, haloMat) {
    const g = new THREE.Group();
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    const mid = p1.clone().addScaledVector(dir, 0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const core = new THREE.Mesh(new THREE.CylinderGeometry(coreR, coreR, len, 12), coreMat);
    const halo = new THREE.Mesh(new THREE.CylinderGeometry(haloR, haloR * 1.25, len, 14), haloMat);
    core.position.copy(mid); core.quaternion.copy(quat);
    halo.position.copy(mid); halo.quaternion.copy(quat);
    g.add(core, halo);
    return g;
  }

  function makeGlowSprite(tex, scale, opacity = 0.85) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    sp.scale.set(scale, scale, 1);
    return sp;
  }

  // Cleanroom Floor & Architectural Backdrop
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(44, 0.5, 22),
    new THREE.MeshStandardMaterial({ map: texFloor, roughness: 0.36, metalness: 0.42 })
  );
  floor.position.set(1.5, -0.25, 0);
  floor.receiveShadow = true;
  scene.add(floor);

  // Recessed glowing cyan walkway & data-bus rails on floor
  [-4.2, 4.2].forEach(z => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(32, 0.025, 0.1), matCyanGlow);
    strip.position.set(1.5, 0.015, z);
    scene.add(strip);
  });
  const busLine = new THREE.Mesh(new THREE.BoxGeometry(27, 0.02, 0.14), matVioletGlow);
  busLine.position.set(1.6, 0.014, 0.25);
  scene.add(busLine);

  // Background Cleanroom Wall Bay Panels & Vertical Light Strips
  const backBayGroup = new THREE.Group();
  for (let x = -14; x <= 18; x += 4) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, 9.2, 0.45), matDarkAlloy);
    col.position.set(x, 4.6, -6.4);
    backBayGroup.add(col);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 7.6, 0.06), matCyanGlow);
    led.position.set(x, 4.6, -6.14);
    backBayGroup.add(led);
    const glassWall = new THREE.Mesh(new THREE.BoxGeometry(3.55, 8.6, 0.08), matGlass);
    glassWall.position.set(x + 2, 4.4, -6.4);
    backBayGroup.add(glassWall);
  }
  scene.add(backBayGroup);

  // Overhead OHT Dual-Rail Monorail & Articulated FOUP Pod
  const ohtGroup = new THREE.Group();
  [2.2, 2.7].forEach(rz => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(30, 0.14, 0.14), matChrome);
    rail.position.set(1.6, 7.85, rz);
    ohtGroup.add(rail);
  });
  [-12, -4, 4, 12].forEach(x => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 9.2), matDarkAlloy);
    beam.position.set(x, 8.0, -1.8);
    ohtGroup.add(beam);
  });
  const ohtCarrier = new THREE.Group();
  const ohtChassis = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.44, 0.82), matCleanWhite);
  const ohtLight = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.07, 0.84), matCyanGlow);
  ohtLight.position.y = -0.12;
  const foupPod = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 0.62), matTitanium);
  foupPod.position.y = -0.62;
  const foupGlass = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.64), matGlass);
  foupGlass.position.y = -0.62;
  ohtCarrier.add(ohtChassis, ohtLight, foupPod, foupGlass);
  ohtCarrier.position.set(-10, 7.45, 2.45);
  ohtGroup.add(ohtCarrier);
  scene.add(ohtGroup);

  // Helper: Precision Beveled Station Pedestal with Underglow
  function makeTechPedestal(x, z, w, d, h = 0.34, glowMat = matCyanGlow) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matDarkAlloy);
    base.position.set(x, h / 2, z);
    base.castShadow = true; base.receiveShadow = true;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.045, d + 0.06), glowMat);
    trim.position.set(x, 0.06, z);
    const topPlate = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, 0.06, d - 0.14), matChrome);
    topPlate.position.set(x, h + 0.02, z);
    g.add(base, trim, topPlate);
    scene.add(g);
    return g;
  }

  // =========================================================================
  // STATION 1: COATER (涂胶旋涂机) at x = -10.4
  // =========================================================================
  const coaterGroup = new THREE.Group();
  coaterGroup.position.set(-10.4, 0, 0.2);
  makeTechPedestal(-10.4, 0.2, 3.4, 3.3, 0.34, matCyanGlow);

  const coaterBody = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.75, 2.5), matTitanium);
  coaterBody.position.y = 1.25; coaterBody.castShadow = true;
  const coaterDeck = new THREE.Mesh(new THREE.BoxGeometry(2.76, 0.12, 2.56), matCleanWhite);
  coaterDeck.position.y = 2.15;
  coaterGroup.add(coaterBody, coaterDeck);

  // Stepped stainless spin-bowl
  const bowlOuter = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.12, 0.42, 36, 1, true), matChrome);
  bowlOuter.position.y = 2.38;
  const bowlRing = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.045, 14, 36), matCyanGlow);
  bowlRing.rotation.x = Math.PI / 2; bowlRing.position.y = 2.59;
  coaterGroup.add(bowlOuter, bowlRing);

  const coaterWafer = new THREE.Group();
  const coaterChuck = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.18, 28), matDarkAlloy);
  const waferDisc1 = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.045, 36), matWafer);
  waferDisc1.position.y = 0.11;
  const resistFilm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.74, 0.74, 0.022, 36),
    new THREE.MeshStandardMaterial({ color: 0xec4899, emissive: 0xbe185d, emissiveIntensity: 0.45, roughness: 0.14, metalness: 0.25, transparent: true, opacity: 0.85 })
  );
  resistFilm.position.y = 0.14;
  coaterWafer.add(coaterChuck, waferDisc1, resistFilm);
  coaterWafer.position.y = 2.22;
  coaterGroup.add(coaterWafer);

  // Articulated Robotic Dispense Arm
  const armPost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.25, 16), matChrome);
  armPost.position.set(-1.0, 2.75, -0.78);
  const armJoint = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), matDarkAlloy);
  armJoint.position.set(-1.0, 3.35, -0.78);
  const armBoom = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.1, 0.12), matCleanWhite);
  armBoom.position.set(-0.46, 3.35, -0.36); armBoom.rotation.y = -0.64;
  const nozzleHead = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.03, 0.34, 14), matChrome);
  nozzleHead.position.set(0, 3.16, 0);
  const resistDrop = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xf472b6 })
  );
  resistDrop.position.set(0, 2.75, 0);
  coaterGroup.add(armPost, armJoint, armBoom, nozzleHead, resistDrop);

  // Glass Process Enclosure Frame
  [[-1.25, -1.15], [1.25, -1.15], [-1.25, 1.15], [1.25, 1.15]].forEach(([px, pz]) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.65, 0.08), matChrome);
    p.position.set(px, 3.0, pz); coaterGroup.add(p);
  });
  const coaterRoof = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.16, 2.45), matDarkAlloy);
  coaterRoof.position.y = 3.85;
  const coaterGlass = new THREE.Mesh(new THREE.BoxGeometry(2.46, 1.56, 2.26), matGlass);
  coaterGlass.position.y = 3.0;
  coaterGroup.add(coaterRoof, coaterGlass);
  scene.add(coaterGroup);

  // =========================================================================
  // STATION 2: EUV LPP SOURCE (锡液滴极紫外光源) at x = -5.6, z = -1.5
  // =========================================================================
  const sourceGroup = new THREE.Group();
  sourceGroup.position.set(-5.6, 0, -1.5);
  makeTechPedestal(-5.6, -1.5, 3.8, 3.5, 0.34, matVioletGlow);

  // Ribbed Vacuum Chamber with Bolted Flanges
  const vesselBack = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 2.85, 32, 1, false, Math.PI * 0.45, Math.PI * 1.1), matTitanium);
  vesselBack.rotation.z = Math.PI / 2; vesselBack.position.y = 2.45; vesselBack.castShadow = true;
  sourceGroup.add(vesselBack);
  [-1.35, -0.7, 0.7, 1.35].forEach(rx => {
    const flange = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.08, 14, 36), matChrome);
    flange.rotation.y = Math.PI / 2; flange.position.set(rx, 2.45, 0);
    sourceGroup.add(flange);
  });
  // Front transparent viewport cylinder
  const vesselGlass = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 2.68, 32), matGlass);
  vesselGlass.rotation.z = Math.PI / 2; vesselGlass.position.y = 2.45;
  sourceGroup.add(vesselGlass);

  // Golden Parabolic Mo/Si Collector Dish
  const collectorDish = new THREE.Mesh(
    new THREE.SphereGeometry(0.98, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.44),
    matGoldMirror
  );
  collectorDish.rotation.z = -Math.PI / 2;
  collectorDish.position.set(-1.12, 2.45, 0);
  sourceGroup.add(collectorDish);

  // Tin Droplet Generator Tower & Falling Tin Droplets
  const tinTower = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 1.15, 18), matChrome);
  tinTower.position.set(0, 4.1, 0);
  const tinCap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 18), matDarkAlloy);
  tinCap.position.set(0, 4.7, 0);
  sourceGroup.add(tinTower, tinCap);

  const tinDroplets = [];
  for (let i = 0; i < 7; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), matChrome);
    d.position.set(0, 3.45 - i * 0.34, 0);
    sourceGroup.add(d);
    tinDroplets.push(d);
  }

  // CO2 Drive Laser Module + Dual-Layer Crimson Beam
  const co2Chassis = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.95, 1.25), matDarkAlloy);
  co2Chassis.position.set(-2.15, 2.45, 0);
  const co2Strip = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.08, 1.28), matLaserHalo);
  co2Strip.position.set(-2.15, 2.75, 0);
  const co2Beam = makeVolumetricBeam(new THREE.Vector3(-1.55, 2.45, 0), new THREE.Vector3(0, 2.45, 0), 0.032, 0.085, matLaserCore, matLaserHalo);
  sourceGroup.add(co2Chassis, co2Strip, co2Beam);

  // Plasma Core & Volumetric Sprite Halo
  const plasmaCore = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 18), matEuvCore);
  plasmaCore.position.set(0, 2.45, 0);
  const plasmaSprite = makeGlowSprite(texGlowViolet, 2.3, 0.92);
  plasmaSprite.position.set(0, 2.45, 0);
  sourceGroup.add(plasmaCore, plasmaSprite);

  // Vacuum Optical Conduit from Source to EUV Scanner
  const conduitOuter = makeVolumetricBeam(new THREE.Vector3(-4.2, 2.45, -1.5), new THREE.Vector3(-1.55, 3.75, -0.45), 0.22, 0.28, matGlass, matGlass);
  const conduitLight = makeVolumetricBeam(new THREE.Vector3(-5.6, 2.45, -1.5), new THREE.Vector3(-1.55, 3.75, -0.45), 0.055, 0.14, matEuvCore, matEuvHalo);
  scene.add(conduitOuter, conduitLight, sourceGroup);

  // =========================================================================
  // STATION 3 & 4: ASML-STYLE EUV MAINFRAME (反射镜组 + 晶圆曝光) at x = -0.4
  // =========================================================================
  const euvGroup = new THREE.Group();
  euvGroup.position.set(-0.4, 0, 0);
  makeTechPedestal(-0.4, 0, 5.0, 4.6, 0.38, matVioletGlow);

  // Pneumatic Vibration-Isolation Legs
  [[-1.95, -1.75], [1.95, -1.75], [-1.95, 1.75], [1.95, 1.75]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.55, 16), matChrome);
    leg.position.set(lx, 0.65, lz); euvGroup.add(leg);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 6.2, 0.26), matTitanium);
    post.position.set(lx, 3.8, lz); post.castShadow = true; euvGroup.add(post);
    const ledRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 5.8, 0.05), matCyanGlow);
    ledRail.position.set(lx * 0.94, 3.8, lz + (lz > 0 ? 0.14 : -0.14)); euvGroup.add(ledRail);
  });

  // Back & Side Structural Armor + Cleanroom HEPA Crown
  const euvBack = new THREE.Mesh(new THREE.BoxGeometry(4.3, 6.1, 0.26), matTitanium);
  euvBack.position.set(0, 3.8, -1.85); euvBack.castShadow = true;
  const euvCrown = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.62, 4.1), matCleanWhite);
  euvCrown.position.set(0, 7.05, 0); euvCrown.castShadow = true;
  const euvCrownTrim = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.12, 4.14), matCyanGlow);
  euvCrownTrim.position.set(0, 6.76, 0);
  euvGroup.add(euvBack, euvCrown, euvCrownTrim);

  // Multi-tier Status Signal Tower Beacon
  const beaconStem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.45, 12), matChrome);
  beaconStem.position.set(1.75, 7.55, 1.55);
  const beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.46, 20), matAlarmBeacon);
  beaconMesh.position.set(1.75, 7.95, 1.55);
  const beaconSprite = makeGlowSprite(texGlowCyan, 1.35, 0.75);
  beaconSprite.position.set(1.75, 7.95, 1.55);
  euvGroup.add(beaconStem, beaconMesh, beaconSprite);

  // Precision Reflective Reticle (Mask) Stage
  const reticleStage = new THREE.Group();
  const reticleHousing = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.18, 1.18), matDarkAlloy);
  const reticleMirror = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.05, 0.88), matGoldMirror);
  reticleMirror.position.y = -0.1;
  const reticleRim = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.04, 1.2), matCyanGlow);
  reticleRim.position.y = 0.05;
  reticleStage.add(reticleHousing, reticleMirror, reticleRim);
  reticleStage.position.set(0.35, 6.05, -0.3);
  euvGroup.add(reticleStage);

  // Zeiss Mo/Si Bragg Projection Optics Column (Cutaway Ring Frame + 4 Gimbal Mirrors)
  const opticsColumnRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.07, 14, 36), matChrome);
  opticsColumnRing1.rotation.x = Math.PI / 2; opticsColumnRing1.position.set(0, 5.15, 0);
  const opticsColumnRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.07, 14, 36), matChrome);
  opticsColumnRing2.rotation.x = Math.PI / 2; opticsColumnRing2.position.set(0, 3.25, 0);
  euvGroup.add(opticsColumnRing1, opticsColumnRing2);

  const m1Pos = new THREE.Vector3(-1.05, 3.85, -0.45);
  const m2Pos = new THREE.Vector3(0.35, 5.95, -0.3);
  const m3Pos = new THREE.Vector3(-0.82, 4.95, 0.48);
  const m4Pos = new THREE.Vector3(0.84, 3.85, 0.25);
  const m5Pos = new THREE.Vector3(0.0, 2.85, 0.45);
  const waferHitPos = new THREE.Vector3(0.0, 1.72, 0.45);

  function addZeissMirror(pos, rx, rz, r = 0.56) {
    const g = new THREE.Group();
    const glassDisc = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.14, 32), matGoldMirror);
    const mountRing = new THREE.Mesh(new THREE.TorusGeometry(r * 1.04, 0.05, 12, 32), matChrome);
    mountRing.rotation.x = Math.PI / 2;
    const backPlate = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.08, 0.09, 32), matDarkAlloy);
    backPlate.position.y = -0.1;
    // 3 piezo actuator struts
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.32, 8), matCopper);
      strut.position.set(Math.cos(a) * r * 0.72, -0.24, Math.sin(a) * r * 0.72);
      g.add(strut);
    }
    g.add(glassDisc, mountRing, backPlate);
    g.position.copy(pos);
    g.rotation.set(rx, 0, rz);
    euvGroup.add(g);
    const spot = makeGlowSprite(texGlowViolet, 0.95, 0.65);
    spot.position.copy(pos);
    euvGroup.add(spot);
    return g;
  }

  addZeissMirror(m1Pos, 0.35, -0.58, 0.54);
  addZeissMirror(m3Pos, -0.45, 0.62, 0.56);
  addZeissMirror(m4Pos, 0.42, -0.56, 0.58);

  // Final High-NA Projection Lens Exit Barrel
  const projBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.34, 0.78, 32), matDarkAlloy);
  projBarrel.position.set(0, 2.72, 0.45);
  const projRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.04, 12, 28), matVioletGlow);
  projRing.rotation.x = Math.PI / 2; projRing.position.set(0, 2.34, 0.45);
  euvGroup.add(projBarrel, projRing);

  // Volumetric EUV Optical Path Beams
  euvGroup.add(
    makeVolumetricBeam(m1Pos, m2Pos, 0.045, 0.13, matEuvCore, matEuvHalo),
    makeVolumetricBeam(m2Pos, m3Pos, 0.045, 0.13, matEuvCore, matEuvHalo),
    makeVolumetricBeam(m3Pos, m4Pos, 0.042, 0.125, matEuvCore, matEuvHalo),
    makeVolumetricBeam(m4Pos, m5Pos, 0.038, 0.115, matEuvCore, matEuvHalo),
    makeVolumetricBeam(m5Pos, waferHitPos, 0.055, 0.19, matEuvCore, matEuvHalo)
  );

  // Dual Magnetic-Levitation Wafer Stage + Laser Interferometer Beams
  const graniteBase = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.52, 2.75), matDarkAlloy);
  graniteBase.position.set(0, 0.78, 0.35);
  const magRailL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 2.55), matChrome);
  magRailL.position.set(-1.35, 1.08, 0.35);
  const magRailR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 2.55), matChrome);
  magRailR.position.set(1.35, 1.08, 0.35);
  euvGroup.add(graniteBase, magRailL, magRailR);

  const chuckStage = new THREE.Group();
  const stageCarriage = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.24, 2.05), matTitanium);
  const chuckRim = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.1, 0.22, 40), matChrome);
  chuckRim.position.y = 0.2;
  const scannerWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 0.94, 0.055, 40), matWaferActive);
  scannerWafer.position.y = 0.33;
  const chuckGlowRing = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.025, 10, 40), matCyanGlow);
  chuckGlowRing.rotation.x = Math.PI / 2; chuckGlowRing.position.y = 0.33;
  chuckStage.add(stageCarriage, chuckRim, scannerWafer, chuckGlowRing);
  chuckStage.position.set(0, 1.35, 0.45);
  euvGroup.add(chuckStage);

  // Laser interferometer red alignment rays
  const interfBeam = makeVolumetricBeam(new THREE.Vector3(-1.75, 1.55, 0.45), new THREE.Vector3(-1.02, 1.55, 0.45), 0.014, 0.036, matLaserCore, matLaserHalo);
  euvGroup.add(interfBeam);

  // Glowing Exposure Slit & Impact Halo on Wafer
  const slitGlow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.035, 0.12), matEuvCore);
  slitGlow.position.set(0, 1.72, 0.45);
  const slitHalo = makeGlowSprite(texGlowViolet, 1.45, 0.88);
  slitHalo.position.set(0, 1.78, 0.45);
  euvGroup.add(slitGlow, slitHalo);

  // Side Cleanroom Glass Panels
  const sideGlassL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 6.0, 3.6), matGlass);
  sideGlassL.position.set(-1.95, 3.8, 0);
  const sideGlassR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 6.0, 3.6), matGlass);
  sideGlassR.position.set(1.95, 3.8, 0);
  euvGroup.add(sideGlassL, sideGlassR);
  scene.add(euvGroup);

  // =========================================================================
  // STATION 5: DEVELOPER (显影烘烤台) at x = 4.8
  // =========================================================================
  const devGroup = new THREE.Group();
  devGroup.position.set(4.8, 0, 0.3);
  makeTechPedestal(4.8, 0.3, 3.3, 3.2, 0.34, matCyanGlow);

  const devBase = new THREE.Mesh(new THREE.BoxGeometry(2.65, 1.72, 2.45), matTitanium);
  devBase.position.y = 1.24; devBase.castShadow = true;
  const devTop = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.1, 2.5), matCleanWhite);
  devTop.position.y = 2.12;
  const devWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.055, 36), matWafer);
  devWafer.position.y = 2.22;
  const devRing = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.04, 12, 36), matCopper);
  devRing.rotation.x = Math.PI / 2; devRing.position.y = 2.21;
  devGroup.add(devBase, devTop, devWafer, devRing);

  // Oscillating Multi-Nozzle TMAH Spray Manifold
  const sprayBar = new THREE.Group();
  const barMain = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.12, 0.14), matChrome);
  barMain.position.y = 2.82;
  for (let i = -3; i <= 3; i++) {
    const nz = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.015, 0.14, 8), matCyanGlow);
    nz.position.set(i * 0.22, 2.7, 0); sprayBar.add(nz);
  }
  const sprayCurtain = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 0.52),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.38, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  sprayCurtain.position.y = 2.46;
  sprayBar.add(barMain, sprayCurtain);
  devGroup.add(sprayBar);

  const devGlass = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.5, 2.3), matGlass);
  devGlass.position.y = 2.86;
  const devCap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 2.4), matDarkAlloy);
  devCap.position.y = 3.65;
  devGroup.add(devGlass, devCap);
  scene.add(devGroup);

  // =========================================================================
  // STATION 6: ICP PLASMA ETCHER (等离子刻蚀机) at x = 9.2
  // =========================================================================
  const etchGroup = new THREE.Group();
  etchGroup.position.set(9.2, 0, 0.2);
  makeTechPedestal(9.2, 0.2, 3.4, 3.4, 0.34, matCyanGlow);

  const etchBase = new THREE.Mesh(new THREE.CylinderGeometry(1.24, 1.36, 1.38, 8), matTitanium);
  etchBase.position.y = 1.05; etchBase.castShadow = true;
  const etchBell = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.06, 1.85, 32), matGlass);
  etchBell.position.y = 2.66;
  const plasmaGlowMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 1.45, 28), matPlasmaGlow);
  plasmaGlowMesh.position.y = 2.66;
  const plasmaRing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.08, 14, 32), matCyanGlow);
  plasmaRing.rotation.x = Math.PI / 2; plasmaRing.position.y = 2.88;
  const etchSprite = makeGlowSprite(texGlowCyan, 2.5, 0.72);
  etchSprite.position.y = 2.75;
  const etchWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.06, 36), matWafer);
  etchWafer.position.y = 1.82;
  etchGroup.add(etchBase, etchBell, plasmaGlowMesh, plasmaRing, etchSprite, etchWafer);

  // Copper RF Induction Coils
  for (let i = 0; i < 4; i++) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.06, 14, 36), matCopper);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 2.15 + i * 0.34;
    etchGroup.add(coil);
  }
  const etchCap = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.22, 0.45, 8), matCleanWhite);
  etchCap.position.y = 3.82; etchCap.castShadow = true;
  const etchCapRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.04, 10, 32), matCyanGlow);
  etchCapRing.rotation.x = Math.PI / 2; etchCapRing.position.y = 3.62;
  etchGroup.add(etchCap, etchCapRing);
  scene.add(etchGroup);

  // =========================================================================
  // STATION 7: ION IMPLANTER (离子注入机) at x = 13.7
  // =========================================================================
  const impGroup = new THREE.Group();
  impGroup.position.set(13.7, 0, 0.2);
  makeTechPedestal(13.7, 0.2, 3.6, 3.4, 0.34, matCyanGlow);

  // High-Voltage Linear Accelerator Tube with Insulator Rings
  const accelTube = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 2.25, 24), matChrome);
  accelTube.rotation.z = Math.PI / 2; accelTube.position.set(-0.75, 2.55, -0.65); accelTube.castShadow = true;
  impGroup.add(accelTube);
  for (let i = 0; i < 5; i++) {
    const ins = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 10, 24), matCopper);
    ins.rotation.y = Math.PI / 2; ins.position.set(-1.55 + i * 0.38, 2.55, -0.65);
    impGroup.add(ins);
  }

  // 90-degree Mass-Analyzer Bending Magnet
  const magnetCore = new THREE.Mesh(new THREE.BoxGeometry(1.38, 1.48, 1.42), matTitanium);
  magnetCore.position.set(0.45, 2.45, -0.5); magnetCore.castShadow = true;
  const magnetCoil = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.26, 1.48), matCopper);
  magnetCoil.position.set(0.45, 2.45, -0.5);
  impGroup.add(magnetCore, magnetCoil);

  // End-Station Chamber + Tilted Target Wafer
  const impEnd = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.25, 1.55), matCleanWhite);
  impEnd.position.set(0.55, 1.48, 0.85); impEnd.castShadow = true;
  const impWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.06, 36), matWaferActive);
  impWafer.rotation.x = Math.PI / 2 - 0.16; impWafer.position.set(0.55, 2.15, 1.66);
  const ionMatCore = new THREE.MeshBasicMaterial({ color: 0xa7f3d0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const ionMatHalo = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
  const ionBeam = makeVolumetricBeam(new THREE.Vector3(0.55, 2.42, 0.15), new THREE.Vector3(0.55, 2.15, 1.62), 0.04, 0.12, ionMatCore, ionMatHalo);
  const ionHitSprite = makeGlowSprite(texGlowCyan, 0.95, 0.8);
  ionHitSprite.position.set(0.55, 2.15, 1.66);
  impGroup.add(impEnd, impWafer, ionBeam, ionHitSprite);
  scene.add(impGroup);

  // Glowing Vacuum Wafer Transfer Tunnels between Stations
  const tunnelPairs = [[-8.7, -2.9], [2.1, 3.15], [6.45, 7.5], [10.9, 11.9]];
  tunnelPairs.forEach(([x1, x2]) => {
    const len = x2 - x1;
    const cx = (x1 + x2) / 2;
    const track = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.92), matDarkAlloy);
    track.position.set(cx, 1.38, 0.35);
    const glassCover = new THREE.Mesh(new THREE.BoxGeometry(len, 0.42, 0.86), matGlass);
    glassCover.position.set(cx, 1.68, 0.35);
    const ledEdge = new THREE.Mesh(new THREE.BoxGeometry(len, 0.035, 0.94), matCyanGlow);
    ledEdge.position.set(cx, 1.48, 0.35);
    scene.add(track, glassCover, ledEdge);
  });

  // Floating Energy / Photon Particle Field
  const pCount = 130;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    pPos[i * 3] = -6.0 + Math.random() * 8.0;
    pPos[i * 3 + 1] = 1.6 + Math.random() * 4.6;
    pPos[i * 3 + 2] = -1.6 + Math.random() * 2.6;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const photonParticles = new THREE.Points(pGeo, new THREE.PointsMaterial({
    color: 0xd8b4fe, size: 0.11, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  scene.add(photonParticles);

  // =========================================================================
  // 5. 3D FLOATING LABELS
  // =========================================================================
  const LABEL_NODES = [
    { id: 'coater', title: '① 涂胶旋涂', sub: '30 nm 均一光刻胶', pos: new THREE.Vector3(-10.4, 4.15, 0.2) },
    { id: 'source', title: '② EUV 光源', sub: '13.5 nm 锡等离子体', pos: new THREE.Vector3(-5.6, 4.95, -1.5) },
    { id: 'optics', title: '③ 反射镜组', sub: 'Mo/Si 40层布拉格镜', pos: new THREE.Vector3(-0.4, 6.55, -0.25) },
    { id: 'scanner', title: '④ 晶圆曝光', sub: '3nm 双工件台扫描', pos: new THREE.Vector3(-0.4, 2.35, 2.15) },
    { id: 'developer', title: '⑤ 显影烘烤', sub: 'TMAH 溶解曝光区', pos: new THREE.Vector3(4.8, 3.95, 0.3) },
    { id: 'etcher', title: '⑥ 等离子刻蚀', sub: 'ICP 垂直微雕沟槽', pos: new THREE.Vector3(9.2, 4.35, 0.2) },
    { id: 'implanter', title: '⑦ 离子注入', sub: 'B⁺/P⁺ 掺杂与良率检', pos: new THREE.Vector3(13.7, 3.85, 0.45) }
  ];

  const labelsLayer = document.getElementById('labels-layer');
  const labelEls = {};
  LABEL_NODES.forEach(node => {
    const el = document.createElement('div');
    el.className = 'label-3d';
    el.innerHTML = `<div class="l-title">${node.title}</div><div class="l-sub">${node.sub}</div>`;
    el.addEventListener('click', () => { stopDemo(); selectStage(node.id); });
    labelsLayer.appendChild(el);
    labelEls[node.id] = el;
  });

  // =========================================================================
  // 6. SMOOTH ORBIT CAMERA
  // =========================================================================
  const camState = {
    target: new THREE.Vector3(-0.4, 2.1, 0.4),
    desiredTarget: new THREE.Vector3(-0.4, 2.1, 0.4),
    pos: new THREE.Vector3(0.6, 4.3, 7.6),
    desiredPos: new THREE.Vector3(0.6, 4.3, 7.6),
    dragging: false,
    panning: false,
    lastX: 0,
    lastY: 0,
    manualOverride: false
  };

  camera.position.copy(camState.pos);
  camera.lookAt(camState.target);

  function setCameraGoal(posArr, targetArr) {
    camState.desiredPos.set(posArr[0], posArr[1], posArr[2]);
    camState.desiredTarget.set(targetArr[0], targetArr[1], targetArr[2]);
    camState.manualOverride = false;
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    camState.dragging = e.button === 0;
    camState.panning = e.button === 2;
    camState.lastX = e.clientX; camState.lastY = e.clientY;
    camState.manualOverride = true;
    if (state.demoPlaying) stopDemo();
  });
  window.addEventListener('pointerup', () => { camState.dragging = false; camState.panning = false; });
  window.addEventListener('pointermove', e => {
    if (!camState.dragging && !camState.panning) return;
    const dx = e.clientX - camState.lastX;
    const dy = e.clientY - camState.lastY;
    camState.lastX = e.clientX; camState.lastY = e.clientY;
    const offset = camState.pos.clone().sub(camState.target);
    if (camState.dragging) {
      const sph = new THREE.Spherical().setFromVector3(offset);
      sph.theta -= dx * 0.006;
      sph.phi = Math.max(0.18, Math.min(Math.PI * 0.47, sph.phi - dy * 0.006));
      offset.setFromSpherical(sph);
      camState.pos.copy(camState.target).add(offset);
      camState.desiredPos.copy(camState.pos);
    } else if (camState.panning) {
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
      const dist = offset.length();
      const panVec = right.multiplyScalar(-dx * dist * 0.0012).addScaledVector(up, dy * dist * 0.0012);
      camState.target.add(panVec); camState.pos.add(panVec);
      camState.desiredTarget.copy(camState.target); camState.desiredPos.copy(camState.pos);
    }
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    camState.manualOverride = true;
    const offset = camState.pos.clone().sub(camState.target);
    const newLen = Math.max(3.2, Math.min(38, offset.length() * (e.deltaY > 0 ? 1.09 : 0.92)));
    offset.setLength(newLen);
    camState.pos.copy(camState.target).add(offset);
    camState.desiredPos.copy(camState.pos);
  }, { passive: false });

  // =========================================================================
  // 7. 2D MICROSCOPIC INSET & WAFER DIE-MAP RENDERERS
  // =========================================================================
  const microCanvas = document.getElementById('micro-canvas');
  const mCtx = microCanvas.getContext('2d');
  const waferCanvas = document.getElementById('wafer-canvas');
  const wCtx = waferCanvas.getContext('2d');

  function drawWaferMap(yieldPct) {
    const W = waferCanvas.width, H = waferCanvas.height;
    const cx = W / 2, cy = H / 2, R = W * 0.44;
    wCtx.clearRect(0, 0, W, H);
    wCtx.beginPath(); wCtx.arc(cx, cy, R, 0, Math.PI * 2);
    wCtx.fillStyle = '#070d1a'; wCtx.fill();
    wCtx.lineWidth = 2; wCtx.strokeStyle = '#38bdf8'; wCtx.stroke();

    const cell = 7;
    let idx = 0;
    for (let y = cy - R + 4; y < cy + R - 4; y += cell) {
      for (let x = cx - R + 4; x < cx + R - 4; x += cell) {
        const dist = Math.hypot(x + cell / 2 - cx, y + cell / 2 - cy);
        if (dist > R - 4) continue;
        idx++;
        const hash = ((idx * 2654435761) % 1000) / 10;
        const isGood = (hash + (dist / R) * 7) < yieldPct;
        wCtx.fillStyle = isGood ? '#10b981' : '#f43f5e';
        wCtx.fillRect(x, y, cell - 1.5, cell - 1.5);
      }
    }
    wCtx.beginPath(); wCtx.arc(cx, cy + R, 3, Math.PI, 0); wCtx.fillStyle = '#e0f2fe'; wCtx.fill();
  }

  function drawMicroscopic(t, metrics) {
    const W = microCanvas.width, H = microCanvas.height;
    mCtx.clearRect(0, 0, W, H);
    mCtx.fillStyle = '#050a14'; mCtx.fillRect(0, 0, W, H);
    mCtx.strokeStyle = 'rgba(56,189,248,0.08)'; mCtx.lineWidth = 1;
    for (let x = 0; x < W; x += 24) { mCtx.beginPath(); mCtx.moveTo(x, 0); mCtx.lineTo(x, H); mCtx.stroke(); }
    for (let y = 0; y < H; y += 24) { mCtx.beginPath(); mCtx.moveTo(0, y); mCtx.lineTo(W, y); mCtx.stroke(); }

    const st = state.stage;
    const isBad = metrics.yieldPct < 70;

    if (st === 'source') {
      const phase = (t * 1.45) % 1;
      mCtx.fillStyle = '#94a3b8'; mCtx.font = '10px sans-serif';
      mCtx.fillText('CO₂ 激光双脉冲', 12, 19); mCtx.fillText('13.5nm EUV 等离子辐射', 194, 19);
      mCtx.strokeStyle = 'rgba(244, 63, 94, 0.9)';
      mCtx.lineWidth = phase > 0.35 && phase < 0.7 ? 5 : 2;
      mCtx.beginPath(); mCtx.moveTo(0, H / 2); mCtx.lineTo(W * 0.48, H / 2); mCtx.stroke();
      const cx = W * 0.5, cy = H * 0.5;
      if (phase < 0.45) {
        mCtx.fillStyle = '#e2e8f0';
        mCtx.beginPath(); mCtx.ellipse(cx, cy, 10 - phase * 8, 10 + phase * 18, 0, 0, Math.PI * 2); mCtx.fill();
      } else {
        const burstR = (phase - 0.45) * 145;
        const g = mCtx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(8, burstR));
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.28, '#c084fc');
        g.addColorStop(0.68, 'rgba(124,58,237,0.35)'); g.addColorStop(1, 'rgba(124,58,237,0)');
        mCtx.fillStyle = g; mCtx.beginPath(); mCtx.arc(cx, cy, burstR, 0, Math.PI * 2); mCtx.fill();
      }
      return;
    }

    if (st === 'optics') {
      const baseY = 120;
      for (let i = 0; i < 8; i++) {
        mCtx.fillStyle = i % 2 === 0 ? '#475569' : '#fde68a';
        mCtx.fillRect(20, baseY + i * 7, W - 40, 6);
      }
      mCtx.fillStyle = '#e2e8f0'; mCtx.font = '10px sans-serif';
      mCtx.fillText('Mo/Si 交替镀膜 (每周期 6.9 nm)', 24, 180);
      for (let k = 0; k < 4; k++) {
        const off = (t * 60 + k * 28) % 110;
        const xHit = 90 + k * 42;
        mCtx.strokeStyle = '#c084fc'; mCtx.lineWidth = 2;
        mCtx.beginPath(); mCtx.moveTo(xHit - 75, 20); mCtx.lineTo(xHit, baseY + k * 5); mCtx.lineTo(xHit + 75, 20); mCtx.stroke();
        mCtx.fillStyle = '#f5d0fe'; mCtx.beginPath();
        mCtx.arc(xHit - 75 + off * 0.68, 20 + off * 0.9, 3, 0, Math.PI * 2); mCtx.fill();
      }
      return;
    }

    if (st === 'coater') {
      mCtx.fillStyle = '#1e293b'; mCtx.fillRect(16, 132, W - 32, 38);
      const filmH = Math.max(14, Math.min(48, 30 * (3000 / state.spinRpm)));
      mCtx.fillStyle = 'rgba(236, 72, 153, 0.85)';
      mCtx.fillRect(16, 132 - filmH, W - 32, filmH);
      mCtx.fillStyle = '#f8fafc'; mCtx.font = '11px sans-serif';
      mCtx.fillText(`光刻胶膜厚 ≈ ${filmH.toFixed(1)} nm  (${state.spinRpm} RPM)`, 22, 26);
      mCtx.fillStyle = '#94a3b8'; mCtx.fillText('单晶硅衬底 (Si)', 22, 156);
      return;
    }

    mCtx.fillStyle = '#1e293b'; mCtx.fillRect(14, 136, W - 28, 36);
    mCtx.fillStyle = '#94a3b8'; mCtx.font = '10px sans-serif'; mCtx.fillText('Si 晶圆衬底', 20, 158);

    if (st === 'scanner' || st === 'overview') {
      mCtx.fillStyle = '#475569';
      [14, 108, 206, 294].forEach(mx => mCtx.fillRect(mx, 14, 34, 10));
      [66, 162, 256].forEach((sx, si) => {
        const grad = mCtx.createLinearGradient(sx, 24, sx, 136);
        grad.addColorStop(0, 'rgba(192,132,252,0.65)');
        grad.addColorStop(1, isBad ? 'rgba(244,63,94,0.52)' : 'rgba(168,85,247,0.14)');
        const spreadW = 24 + Math.abs(state.defocus) * 0.55;
        mCtx.fillStyle = grad;
        mCtx.beginPath(); mCtx.moveTo(sx - 12, 24); mCtx.lineTo(sx + 12, 24);
        mCtx.lineTo(sx + spreadW, 136); mCtx.lineTo(sx - spreadW, 136); mCtx.closePath(); mCtx.fill();
        for (let p = 0; p < 3; p++) {
          const py = 26 + ((t * 95 + p * 36 + si * 19) % 105);
          mCtx.fillStyle = '#f5d0fe'; mCtx.beginPath(); mCtx.arc(sx + Math.sin(py * 0.2) * 4, py, 2.5, 0, Math.PI * 2); mCtx.fill();
        }
      });
    }

    const pillars = [31, 125, 223, 308];
    const shift = (state.overlay - 1.2) * 2.6;
    const collapseTilt = state.dose >= 50 ? 0.34 : 0;
    const bridgeFill = state.dose <= 22 || Math.abs(state.defocus) >= 35;

    pillars.forEach((px, idx) => {
      const w = Math.max(10, Math.min(44, metrics.cd * 9.5));
      const h = st === 'etcher' ? 60 : 50;
      mCtx.save(); mCtx.translate(px + shift, 136);
      if (collapseTilt > 0) mCtx.rotate((idx % 2 === 0 ? 1 : -1) * collapseTilt);
      mCtx.fillStyle = st === 'etcher' ? '#38bdf8' : (isBad ? '#fb7185' : '#ec4899');
      mCtx.fillRect(-w / 2, -h, w, h);
      mCtx.restore();
    });

    if (bridgeFill) {
      mCtx.fillStyle = 'rgba(244, 63, 94, 0.58)'; mCtx.fillRect(30, 118, W - 60, 18);
    }

    if (st === 'etcher' || st === 'implanter') {
      const ionColor = st === 'etcher' ? '#38bdf8' : '#34d399';
      for (let i = 0; i < 12; i++) {
        const ix = 32 + i * 25, iy = 22 + ((t * 130 + i * 29) % 126);
        mCtx.fillStyle = ionColor; mCtx.beginPath(); mCtx.arc(ix, iy, 2.6, 0, Math.PI * 2); mCtx.fill();
      }
    }

    mCtx.fillStyle = isBad ? '#fb7185' : '#34d399'; mCtx.font = 'bold 11px sans-serif';
    const stamp = state.dose >= 50 ? '× 线条倒塌 / 过曝' : (state.dose <= 22 ? '× 欠曝残胶桥接' : (Math.abs(state.defocus) >= 35 ? '× 离焦边缘模糊' : (state.overlay >= 5.5 ? '× 套刻偏位短路' : `✓ 线宽 ${metrics.cd.toFixed(1)} nm 清晰`)));
    mCtx.fillText(stamp, 14, H - 8);
  }

  // =========================================================================
  // 8. UI BINDING & PANEL RENDERING
  // =========================================================================
  const elStationName = document.getElementById('panel-station-name');
  const elSubtitle = document.getElementById('station-subtitle');
  const elDesc = document.getElementById('station-desc');
  const elFormula = document.getElementById('formula-box');
  const elControls = document.getElementById('controls-container');
  const elKpiDose = document.getElementById('kpi-dose');
  const elKpiCd = document.getElementById('kpi-cd');
  const elKpiYield = document.getElementById('kpi-yield');
  const elKpiYieldBox = document.getElementById('kpi-yield-box');
  const elStatusPill = document.getElementById('status-pill');
  const elAlertCard = document.getElementById('alert-card');
  const elAlertTitle = document.getElementById('alert-title');
  const elAlertBody = document.getElementById('alert-body');
  const elMicroTitle = document.getElementById('micro-title');
  const elMicroScale = document.getElementById('micro-scale');
  const elMicroLegend = document.getElementById('micro-legend');
  const elWaferDieCount = document.getElementById('wafer-die-count');

  function renderControls() {
    const st = STATIONS[state.stage];
    elControls.innerHTML = '';
    st.controls.forEach(key => {
      const spec = CONTROL_SPECS[key];
      const wrap = document.createElement('div');
      wrap.className = 'slider-item';
      wrap.innerHTML = `
        <div class="slider-top">
          <span class="slider-label">${spec.label} <span class="slider-safe">(${spec.safe})</span></span>
          <span class="slider-val" id="val-${key}">${state[key]}${spec.unit}</span>
        </div>
        <input type="range" id="range-${key}" min="${spec.min}" max="${spec.max}" step="${spec.step}" value="${state[key]}" />
      `;
      elControls.appendChild(wrap);
      wrap.querySelector('input').addEventListener('input', e => {
        state[key] = parseFloat(e.target.value);
        if (state.demoPlaying) stopDemo();
        syncMetricsUI();
      });
    });
  }

  function syncMetricsUI() {
    const metrics = computeMetrics();
    elKpiDose.innerHTML = `${Math.round(state.dose)} <small>mJ/cm²</small>`;
    elKpiCd.innerHTML = `${metrics.cd.toFixed(1)} <small>nm</small>`;
    elKpiYield.innerHTML = `${metrics.yieldPct.toFixed(1)}<small>%</small>`;
    elWaferDieCount.textContent = `${metrics.yieldPct.toFixed(1)}%`;
    elKpiYieldBox.classList.remove('warn', 'danger');
    elWaferDieCount.classList.remove('danger');

    if (metrics.alert && metrics.alert.level === 'danger') {
      elKpiYieldBox.classList.add('danger');
      elWaferDieCount.classList.add('danger');
      elAlertCard.classList.remove('hidden');
      elAlertTitle.textContent = metrics.alert.title;
      elAlertBody.textContent = metrics.alert.body;
      elStatusPill.textContent = '良率告警';
      elStatusPill.className = 'status-pill alarm';
      playAlarmSfx();
    } else if (metrics.alert && metrics.alert.level === 'warn') {
      elKpiYieldBox.classList.add('warn');
      elAlertCard.classList.remove('hidden');
      elAlertTitle.textContent = metrics.alert.title;
      elAlertBody.textContent = metrics.alert.body;
      elStatusPill.textContent = state.running ? '运行中' : '已暂停';
      elStatusPill.className = `status-pill ${state.running ? 'running' : 'paused'}`;
    } else {
      elAlertCard.classList.add('hidden');
      elStatusPill.textContent = state.running ? '运行中' : '已暂停';
      elStatusPill.className = `status-pill ${state.running ? 'running' : 'paused'}`;
    }

    STATIONS[state.stage].controls.forEach(key => {
      const spec = CONTROL_SPECS[key];
      const valEl = document.getElementById(`val-${key}`);
      const rangeEl = document.getElementById(`range-${key}`);
      if (valEl) {
        const v = spec.step < 1 ? state[key].toFixed(1) : Math.round(state[key]);
        valEl.textContent = `${v}${spec.unit}`;
        valEl.classList.toggle('danger', spec.dangerFn(state[key]));
      }
      if (rangeEl) rangeEl.value = state[key];
    });

    drawWaferMap(metrics.yieldPct);
  }

  function selectStage(stageId, silent = false) {
    if (!STATIONS[stageId]) return;
    state.stage = stageId;
    const st = STATIONS[stageId];
    elStationName.textContent = st.name;
    elSubtitle.textContent = st.subtitle;
    elDesc.textContent = st.desc;
    elFormula.innerHTML = st.formula;
    elMicroTitle.textContent = st.microTitle;
    elMicroScale.textContent = st.microScale;
    elMicroLegend.textContent = st.microLegend;

    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.stage === stageId));
    Object.keys(labelEls).forEach(k => labelEls[k].classList.toggle('active', k === stageId));
    setCameraGoal(st.camPos, st.camTarget);
    renderControls();
    syncMetricsUI();
    if (!silent) playClickSfx(560);
  }

  document.querySelectorAll('.nav-btn').forEach(btn => btn.addEventListener('click', () => { stopDemo(); selectStage(btn.dataset.stage); }));
  const aspectButtons = [...document.querySelectorAll('.aspect-btn')];
  const phonePortrait = window.matchMedia('(max-width: 640px) and (orientation: portrait)');
  let manualAspect = false;

  function setAspect(aspect) {
    document.body.classList.remove('aspect-16-9', 'aspect-4-3', 'aspect-9-16');
    document.body.classList.add(`aspect-${aspect}`);
    syncAspectLayout();
  }

  aspectButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      manualAspect = true;
      setAspect(btn.dataset.aspect);
      playClickSfx(660);
    });
  });

  const btnToggleRun = document.getElementById('btn-toggle-run');
  btnToggleRun.addEventListener('click', () => {
    state.running = !state.running;
    btnToggleRun.textContent = state.running ? '⏸ 暂停产线' : '▶ 启动产线';
    syncMetricsUI(); playClickSfx(480);
  });

  document.getElementById('btn-trigger-fault').addEventListener('click', () => {
    stopDemo(); selectStage('scanner', true);
    state.dose = state.dose >= 50 ? 36 : 58;
    syncMetricsUI();
  });

  const btnSfx = document.getElementById('btn-sfx');
  btnSfx.addEventListener('click', () => {
    state.sfx = !state.sfx;
    btnSfx.classList.toggle('active', state.sfx);
    btnSfx.textContent = state.sfx ? '🔊 音效' : '🔇 静音';
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    stopDemo();
    Object.assign(state, { ...DEFAULTS, time: state.time, demoPlaying: false, demoTimer: 0 });
    btnToggleRun.textContent = '⏸ 暂停产线';
    selectStage('scanner');
  });

  document.getElementById('btn-fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  });

  // =========================================================================
  // 9. CHOREOGRAPHED DOUYIN AUTO-TOUR (23s)
  // =========================================================================
  const TOUR_SCRIPT = [
    { t: 0.0, stage: 'scanner', tag: '开场钩子', text: '把 EUV 曝光剂量拉高到 58 mJ/cm²，3nm 晶圆会发生什么？' },
    { t: 1.6, stage: 'scanner', tag: '过曝警报', text: '超出工艺窗口！纳米线条瞬间倒塌桥接，良率暴跌至 10% 以下' },
    { t: 4.4, stage: 'scanner', tag: '精准回调', text: '回调至 36 mJ/cm² 最佳剂量，良率立刻恢复 98%+' },
    { t: 6.5, stage: 'overview', tag: '全景总览', text: '走进 3nm EUV 超净间：七大核心精密机台全线联动' },
    { t: 9.2, stage: 'coater', tag: '01 涂胶', text: '3000 RPM 高速离心旋涂，铺出仅 30nm 厚的均匀光刻胶' },
    { t: 11.4, stage: 'source', tag: '02 光源', text: 'CO₂ 激光每秒轰击 50,000 颗液态锡滴，点亮 13.5nm 极紫外光' },
    { t: 13.8, stage: 'optics', tag: '03 反射镜', text: '玻璃会吸收 EUV！只能用 40 层 Mo/Si 超光滑反射镜 4:1 缩印' },
    { t: 16.2, stage: 'developer', tag: '04 显影', text: 'TMAH 显影液冲走曝光断键区，显露出清晰的三维纳米沟槽' },
    { t: 18.4, stage: 'etcher', tag: '05 刻蚀', text: '高频等离子体垂直轰击硅片，雕出深宽比 10:1 的纳米鳍片' },
    { t: 20.6, stage: 'implanter', tag: '06 注入', text: '高能离子注入掺杂并终检良率，一颗 3nm 芯片就此诞生！' }
  ];

  const btnDemo = document.getElementById('btn-demo');
  const elTourCaption = document.getElementById('tour-caption');
  const elTourTag = document.getElementById('tour-step-tag');
  const elTourText = document.getElementById('tour-caption-text');
  let lastTourStep = -1;

  function startDemo() {
    if (document.body.classList.contains('aspect-9-16')) {
      document.getElementById('knowledge-details').scrollTop = 0;
    }
    state.demoPlaying = true; state.demoTimer = 0; state.running = true; lastTourStep = -1;
    btnDemo.classList.add('playing'); btnDemo.textContent = '⏹ 停止演示';
    elTourCaption.classList.remove('hidden'); playClickSfx(620);
  }

  function stopDemo() {
    if (!state.demoPlaying) return;
    state.demoPlaying = false;
    btnDemo.classList.remove('playing'); btnDemo.textContent = '▶ 抖音自动演示';
    elTourCaption.classList.add('hidden');
  }

  btnDemo.addEventListener('click', () => { if (state.demoPlaying) stopDemo(); else startDemo(); });

  function updateDemo(dt) {
    if (!state.demoPlaying) return;
    state.demoTimer += dt;
    if (state.demoTimer > 23.2) { stopDemo(); return; }
    let stepIdx = 0;
    for (let i = 0; i < TOUR_SCRIPT.length; i++) if (state.demoTimer >= TOUR_SCRIPT[i].t) stepIdx = i;
    if (stepIdx !== lastTourStep) {
      lastTourStep = stepIdx;
      const item = TOUR_SCRIPT[stepIdx];
      elTourTag.textContent = item.tag;
      elTourText.textContent = item.text;
      if (state.stage !== item.stage) selectStage(item.stage, true);
    }
    if (state.demoTimer >= 0.8 && state.demoTimer < 2.2) {
      state.dose = Math.round(36 + ((state.demoTimer - 0.8) / 1.4) * 22);
      syncMetricsUI();
    } else if (state.demoTimer >= 3.8 && state.demoTimer < 4.7) {
      state.dose = Math.round(58 - ((state.demoTimer - 3.8) / 0.9) * 22);
      syncMetricsUI();
    }
  }

  // =========================================================================
  // 10. ANIMATION LOOP & RESIZE
  // =========================================================================
  const canvasWrap = document.getElementById('canvas-wrap');
  const diagnosticDock = document.getElementById('portrait-diagnostics');
  const diagnosticCards = ['micro-card', 'wafer-map-card'].map(id => document.getElementById(id));
  let renderWidth = 0, renderHeight = 0;

  function syncAspectLayout() {
    const portrait = document.body.classList.contains('aspect-9-16');
    const parent = portrait ? diagnosticDock : canvasWrap;
    diagnosticCards.forEach(card => {
      if (card.parentElement !== parent) parent.appendChild(card);
    });
    aspectButtons.forEach(btn => {
      const active = document.body.classList.contains(`aspect-${btn.dataset.aspect}`);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    handleResize();
  }

  function handleResize() {
    const w = canvasWrap.clientWidth;
    const h = canvasWrap.clientHeight;
    if (!w || !h || (w === renderWidth && h === renderHeight)) return;
    renderWidth = w;
    renderHeight = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function applyDefaultAspect() {
    if (!manualAspect) setAspect(phonePortrait.matches ? '9-16' : '16-9');
  }

  new MutationObserver(syncAspectLayout).observe(document.body, {
    attributes: true, attributeFilter: ['class']
  });
  phonePortrait.addEventListener('change', applyDefaultAspect);
  window.addEventListener('resize', handleResize);
  if ('ResizeObserver' in window) new ResizeObserver(handleResize).observe(canvasWrap);
  if (phonePortrait.matches && document.body.classList.contains('aspect-16-9')) {
    applyDefaultAspect();
  } else {
    syncAspectLayout();
  }

  function updateLabels() {
    const w = canvasWrap.clientWidth, h = canvasWrap.clientHeight;
    LABEL_NODES.forEach(node => {
      const el = labelEls[node.id];
      const p = node.pos.clone().project(camera);
      if (p.z > 1) { el.style.opacity = '0'; return; }
      el.style.left = `${(p.x * 0.5 + 0.5) * w}px`;
      el.style.top = `${(-p.y * 0.5 + 0.5) * h}px`;
      const show = state.stage === 'overview' || state.stage === node.id || (state.stage === 'scanner' && node.id === 'optics');
      el.style.opacity = show ? '1' : '0.26';
    });
  }

  let prevTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;

    updateDemo(dt);
    const metrics = computeMetrics();
    const isAlarm = metrics.alert && metrics.alert.level === 'danger';

    if (state.running) {
      state.time += dt;
      const t = state.time;

      ohtCarrier.position.x = -10.8 + ((t * 2.4) % 25.0);
      coaterWafer.rotation.y += dt * (state.spinRpm / 160);
      resistDrop.position.y = 3.0 - ((t * 1.9) % 0.68);

      tinDroplets.forEach((d, idx) => { d.position.y = 3.55 - ((t * 3.8 + idx * 0.34) % 2.1); });
      const pulse = 0.85 + 0.42 * Math.sin(t * 26);
      plasmaCore.scale.setScalar(pulse * (state.laserKw / 30));
      plasmaSprite.scale.setScalar(2.1 + 0.55 * Math.sin(t * 22));
      rimViolet.intensity = (2.6 + 1.0 * Math.sin(t * 16)) * (state.dose / 36);

      const scanZ = Math.sin(t * 2.2) * 0.3;
      const scanX = Math.cos(t * 1.1) * 0.25;
      chuckStage.position.z = 0.45 + scanZ;
      chuckStage.position.x = scanX;
      reticleStage.position.z = -0.3 - scanZ * 0.48;
      slitGlow.scale.x = 0.9 + 0.22 * Math.sin(t * 14);
      slitHalo.scale.setScalar(1.35 + 0.25 * Math.sin(t * 18));

      sprayBar.position.z = Math.sin(t * 2.8) * 0.62;
      matPlasmaGlow.opacity = Math.min(0.75, Math.max(0.24, 0.38 + 0.2 * Math.sin(t * 12) * (state.etchPower / 650)));
      plasmaRing.rotation.z = t * 1.8;
      etchSprite.scale.setScalar(2.2 + 0.35 * Math.sin(t * 11));
      ionHitSprite.scale.setScalar(0.85 + 0.25 * Math.sin(t * 16));

      const arr = photonParticles.geometry.attributes.position.array;
      for (let i = 0; i < pCount; i++) {
        arr[i * 3 + 1] -= dt * 0.9;
        if (arr[i * 3 + 1] < 1.55) arr[i * 3 + 1] = 6.1;
      }
      photonParticles.geometry.attributes.position.needsUpdate = true;
    }

    if (isAlarm) {
      const flash = 0.5 + 0.5 * Math.sin(now * 0.018);
      matAlarmBeacon.color.setHex(0xf43f5e);
      matAlarmBeacon.emissive.setHex(0xe11d48);
      matAlarmBeacon.emissiveIntensity = 1.2 + flash * 2.2;
      beaconSprite.material.map = texGlowRed;
      beaconSprite.scale.setScalar(1.6 + flash * 0.7);
      alarmLight.intensity = flash * 4.2;
      matWaferActive.emissive.setHex(0xe11d48);
      matWaferActive.emissiveIntensity = 0.55 + flash * 0.65;
    } else {
      matAlarmBeacon.color.setHex(0x10b981);
      matAlarmBeacon.emissive.setHex(0x10b981);
      matAlarmBeacon.emissiveIntensity = 1.2;
      beaconSprite.material.map = texGlowCyan;
      beaconSprite.scale.setScalar(1.25);
      alarmLight.intensity = 0;
      matWaferActive.emissive.setHex(0x6d28d9);
      matWaferActive.emissiveIntensity = 0.48;
    }

    if (!camState.manualOverride) {
      camState.pos.lerp(camState.desiredPos, 1 - Math.exp(-4.5 * dt));
      camState.target.lerp(camState.desiredTarget, 1 - Math.exp(-4.5 * dt));
    }
    camera.position.copy(camState.pos);
    camera.lookAt(camState.target);

    renderer.render(scene, camera);
    updateLabels();
    drawMicroscopic(state.time, metrics);
  }

  window.__EUV_APP = { selectStage, startDemo, stopDemo, state, syncMetricsUI };
  selectStage('scanner', true);
  requestAnimationFrame(animate);
})();
