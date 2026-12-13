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
    defocus: 0,     // nm (optimal -15..15, danger |defocus| > 35)
    overlay: 1.2,   // nm (optimal < 2.5, danger > 5.5)
    spinRpm: 3000,  // rpm (optimal 2400-3600)
    laserKw: 30,    // kW CO2 drive laser (optimal 25-35)
    etchPower: 650, // W ICP plasma power (optimal 550-750)
    implantKev: 45  // keV ion energy (optimal 35-60)
  };

  const state = { ...DEFAULTS, time: 0, demoPlaying: false, demoTimer: 0 };

  function computeMetrics() {
    const doseErr = Math.abs(state.dose - 36);
    const defocusErr = Math.abs(state.defocus);
    const overlayErr = Math.max(0, state.overlay - 1.5);
    const spinErr = Math.abs(state.spinRpm - 3000) / 1000;
    const etchErr = Math.abs(state.etchPower - 650) / 150;

    // Critical Dimension (target 3.0 nm Fin/GAA gate)
    // Higher dose shrinks positive resist line; defocus broadens/blurs CD
    let cd = 3.0 - (state.dose - 36) * 0.045 + (defocusErr * 0.014);
    cd = Math.max(1.2, Math.min(7.5, cd));

    // Yield model (realistic cliff outside process window)
    let penalty = 0;
    if (doseErr > 6) penalty += Math.pow(doseErr - 6, 1.55) * 1.45;
    if (defocusErr > 15) penalty += Math.pow(defocusErr - 15, 1.38) * 0.85;
    if (overlayErr > 1.2) penalty += Math.pow(overlayErr - 1.2, 1.7) * 3.8;
    penalty += spinErr * 2.2 + etchErr * 1.8;

    const yieldPct = Math.max(4.2, Math.min(99.2, 98.4 - penalty));

    // Determine specific failure mode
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
        body: `当前参数组合已逼近良率悬崖，建议将剂量控制在 32~40 mJ/cm²、离焦 ±15 nm 内、套刻 < 2.5 nm。`
      };
    }

    return { cd, yieldPct, alert };
  }

  // =========================================================================
  // 2. STATION DEFINITIONS (CAMERA, TEXT, FORMULAS, CONTROLS)
  // =========================================================================
  const STATIONS = {
    overview: {
      name: '◎ 全景 · EUV 晶圆产线',
      subtitle: '300mm 先进制程全线联动',
      desc: '超净间内六大核心设备高低错落：硅片先旋涂光刻胶，由 13.5nm 极紫外光源经十余面超光滑反射镜缩印电路，再经显影、等离子刻蚀与离子注入制成芯片。',
      microTitle: '微观过程 · 芯片分层制造总览',
      microScale: '比例尺 15 nm',
      microLegend: '光刻定义纳米图形 → 刻蚀雕刻三维鳍片 → 离子注入赋予半导体电性',
      formula: `<div class="f-eq">R = k₁ · λ / NA   (瑞利判据)</div>
<div class="f-note">λ = 13.5 nm · NA = 0.33 (High-NA 0.55)</div>
<div class="f-eq">DOF = k₂ · λ / NA²</div>
<div class="f-note">极短波长换来极限分辨率，但焦深压缩至数十纳米</div>`,
      camPos: [16.5, 11.8, 18.5],
      camTarget: [0.0, 2.2, 0.0],
      controls: ['dose', 'defocus', 'overlay']
    },
    coater: {
      name: '◎ 涂胶旋涂机',
      subtitle: '光刻胶旋涂 · 膜厚均一化',
      desc: '机械臂将 300mm 单晶硅片吸附在高速真空吸盘上，滴加几毫升 EUV 化学放大光刻胶，以 3000 RPM 离心甩平至约 30 nm 均匀薄膜，随后软烘去溶剂。',
      microTitle: '微观过程 · 离心旋涂成膜',
      microScale: '膜厚 ~30 nm',
      microLegend: '高速离心力与表面张力平衡，使光刻胶厚度误差控制在 ±0.5 nm 内',
      formula: `<div class="f-eq">h ∝ η / √ω   (旋涂厚度定律)</div>
<div class="f-note">转速 ω 越高膜越薄；过厚易倒塌，过薄抗刻蚀不足</div>`,
      camPos: [-11.5, 5.2, 7.6],
      camTarget: [-10.2, 2.2, 0.4],
      controls: ['spinRpm', 'dose']
    },
    source: {
      name: '◎ EUV 极紫外光源',
      subtitle: '锡液滴激光等离子体 (LPP)',
      desc: '真空腔内每秒喷射 50,000 颗直径仅 30 μm 的液态锡滴，高功率 CO₂ 激光双脉冲精准轰击每一颗锡滴，瞬间气化出 50 万度高温等离子体，辐射 13.5 nm 极紫外光。',
      microTitle: '微观过程 · 双脉冲轰击锡液滴',
      microScale: '锡滴 30 μm',
      microLegend: '预脉冲将锡滴拍扁成薄饼 → 主脉冲轰击产生 13.5nm EUV 等离子体',
      formula: `<div class="f-eq">Sn(l) + CO₂ Laser → Sn⁸⁺~Sn¹⁴⁺ + hν(13.5 nm)</div>
<div class="f-note">每秒 50,000 次精准击打，相当于百米外击中飞行中的发丝</div>`,
      camPos: [-5.4, 5.0, 8.2],
      camTarget: [-5.5, 2.6, -1.6],
      controls: ['laserKw', 'dose']
    },
    optics: {
      name: '◎ 蔡司反射镜组',
      subtitle: 'Mo/Si 40 层布拉格反射镜 · 4:1 缩印',
      desc: '13.5 nm 极紫外光会被空气和任何玻璃透镜瞬间吸收！因此整机抽成超高真空，改用十余面由 40 层钼/硅交替镀膜的超光滑反射镜，将掩膜板电路 4:1 缩小投影。',
      microTitle: '微观过程 · Mo/Si 布拉格反射',
      microScale: '周期 6.9 nm',
      microLegend: '单层仅反射极少 EUV，40 层相干叠加使反射率达 ~70%，面形误差小于一原子',
      formula: `<div class="f-eq">2d · sinθ = mλ   (布拉格反射条件)</div>
<div class="f-note">每面镜子损失 ~30% 光强，10 面镜后到达晶圆的光不足 2%</div>`,
      camPos: [-0.8, 7.6, 8.8],
      camTarget: [-0.5, 4.4, -0.5],
      controls: ['defocus', 'dose']
    },
    scanner: {
      name: '◎ 晶圆曝光机',
      subtitle: '双工件台磁悬浮 · 步进扫描曝光',
      desc: '磁悬浮双工件台以纳米级精度托举晶圆高速步进扫描。调节下方曝光剂量、离焦与套刻误差：一旦越过 50 mJ/cm² 或焦深边界，3nm 线条立刻倒塌桥接！',
      microTitle: '微观过程 · 光刻胶分子断键',
      microScale: '线宽 3.0 nm',
      microLegend: 'EUV 光子(92 eV)电离产生二次电子与光酸，精准切开曝光区高分子链',
      formula: `<div class="f-eq">E = hc / λ ≈ 91.8 eV (极紫外单光子能量)</div>
<div class="f-note">安全窗口：剂量 32~40 mJ/cm² · 离焦 ±15 nm · 套刻 <2.5 nm</div>`,
      camPos: [0.4, 4.6, 8.0],
      camTarget: [-0.5, 2.1, 0.5],
      controls: ['dose', 'defocus', 'overlay']
    },
    developer: {
      name: '◎ 显影烘烤台',
      subtitle: '曝光后烘烤 (PEB) 与 TMAH 显影',
      desc: '曝光后的晶圆先经精密热板烘烤扩散光酸，再喷淋 TMAH 碱性显影液。正性光刻胶中见光断键的区域被迅速溶解冲走，留下清晰的三维纳米保护掩膜。',
      microTitle: '微观过程 · 显影液选择性溶解',
      microScale: '沟槽 3.0 nm',
      microLegend: '曝光区聚合物极性改变被 TMAH 溶解除去，未曝光区完整保留',
      formula: `<div class="f-eq">R-COOH + OH⁻(TMAH) → R-COO⁻(可溶) + H₂O</div>
<div class="f-note">显影后若剂量异常，此处直接暴露桥接粘连或线条倒塌</div>`,
      camPos: [5.4, 4.9, 7.6],
      camTarget: [4.6, 2.2, 0.3],
      controls: ['dose', 'defocus']
    },
    etcher: {
      name: '◎ 等离子刻蚀机',
      subtitle: '电感耦合等离子体 (ICP) 各向异性刻蚀',
      desc: '腔室内通入含氟/氯工艺气体并激发紫青色高频等离子体。高能离子在电场加速下垂直轰击裸露的硅片表面，像纳米微雕刀般刻出深而笔直的沟槽与鳍片。',
      microTitle: '微观过程 · 垂直等离子体轰击',
      microScale: '深宽比 10:1',
      microLegend: 'CFₓ/Cl⁺ 离子垂直轰击裸露 Si，侧壁钝化保护，确保沟槽笔直不钻蚀',
      formula: `<div class="f-eq">Si(s) + 4F*(plasma) → SiF₄(g)↑</div>
<div class="f-note">射频功率过高易损伤栅氧，过低导致刻蚀不彻底</div>`,
      camPos: [9.8, 5.2, 7.8],
      camTarget: [9.0, 2.4, 0.2],
      controls: ['etchPower', 'dose']
    },
    implanter: {
      name: '◎ 离子注入机',
      subtitle: '高能粒子束掺杂 · 晶圆良率终检',
      desc: '高能加速器将硼(B⁺)或磷(P⁺)离子加速至数万电子伏特，像纳米子弹一样打入硅晶格特定区域形成 P/N 结，随后退火激活并扫描整片 300mm 晶圆良率图。',
      microTitle: '微观过程 · 掺杂离子嵌入晶格',
      microScale: '结深 12 nm',
      microLegend: '高能 B⁺/P⁺ 穿透栅极两侧形成源/漏区，最终构成数十亿个 3nm 晶体管',
      formula: `<div class="f-eq">Rp = f(E_ion, M_ion)   (投影射程)</div>
<div class="f-note">注入能量决定结深，最终良率由前道光刻与刻蚀共同决定</div>`,
      camPos: [14.6, 5.0, 7.6],
      camTarget: [13.5, 2.2, 0.2],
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
  // 3. WEB AUDIO SYNTHESIZED SFX (NO EXTERNAL AUDIO FILES NEEDED)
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

  function playClickSfx(freq = 520) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.45, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
  }

  function playAlarmSfx() {
    const now = performance.now();
    if (now - lastAlarmBeep < 950) return;
    lastAlarmBeep = now;
    const ctx = ensureAudio();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(740, ctx.currentTime);
    osc.frequency.setValueAtTime(520, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.045, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  }

  // =========================================================================
  // 4. THREE.JS 3D EUV CLEANROOM FAB SCENE
  // =========================================================================
  const canvas = document.getElementById('webgl-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe3ecf5);
  scene.fog = new THREE.Fog(0xe3ecf5, 34, 72);

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 140);

  // Lighting: Bright Scientific Cleanroom Studio
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0xb8cbe0, 0.92);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 1.05);
  dirLight.position.set(16, 26, 18);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 64;
  const d = 22;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  dirLight.shadow.bias = -0.0005;
  scene.add(dirLight);

  const fillLight = new THREE.DirectionalLight(0xc7d2fe, 0.45);
  fillLight.position.set(-14, 12, -10);
  scene.add(fillLight);

  // EUV Point Light (violet glow inside scanner/source)
  const euvPointLight = new THREE.PointLight(0x9333ea, 2.2, 12);
  euvPointLight.position.set(-0.5, 4.2, 0.2);
  scene.add(euvPointLight);

  // Alarm Beacon Light
  const alarmLight = new THREE.PointLight(0xff1e1e, 0, 14);
  alarmLight.position.set(-0.5, 6.2, 1.5);
  scene.add(alarmLight);

  // Materials Palette
  const matCleanWhite = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.32, metalness: 0.12 });
  const matMachineGray = new THREE.MeshStandardMaterial({ color: 0xd0dbe8, roughness: 0.38, metalness: 0.35 });
  const matDarkSteel = new THREE.MeshStandardMaterial({ color: 0x2a394e, roughness: 0.35, metalness: 0.65 });
  const matChrome = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.14, metalness: 0.88 });
  const matBlueAccent = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.35, metalness: 0.25 });
  const matGlass = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe, transparent: true, opacity: 0.28, roughness: 0.08, metalness: 0.05
  });
  const matWafer = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12, metalness: 0.92 });
  const matWaferGlow = new THREE.MeshStandardMaterial({
    color: 0x3b82f6, emissive: 0x6d28d9, emissiveIntensity: 0.45, roughness: 0.15, metalness: 0.85
  });
  const matMirror = new THREE.MeshStandardMaterial({
    color: 0xfef3c7, emissive: 0x7c3aed, emissiveIntensity: 0.18, roughness: 0.06, metalness: 0.96
  });
  const matEuvBeam = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.82 });
  const matLaserRed = new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.88 });
  const matPlasma = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 });
  const matYellowSafety = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.15 });
  const matAlarmBeacon = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.5 });

  // Cleanroom Floor & Platform Base
  const floorGeo = new THREE.BoxGeometry(34, 0.5, 16);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xedf2f7, roughness: 0.55, metalness: 0.08 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(1.5, -0.25, 0);
  floor.receiveShadow = true;
  scene.add(floor);

  const gridHelper = new THREE.GridHelper(32, 32, 0x94a3b8, 0xcbd5e1);
  gridHelper.position.set(1.5, 0.01, 0);
  scene.add(gridHelper);

  // Cleanroom yellow safety walkway stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(31, 0.02, 0.18), matYellowSafety);
  stripe.position.set(1.5, 0.015, 4.4);
  scene.add(stripe);

  // Overhead OHT Wafer Transport Rail
  const railGroup = new THREE.Group();
  const railBeam = new THREE.Mesh(new THREE.BoxGeometry(28.5, 0.18, 0.24), matDarkSteel);
  railBeam.position.set(1.6, 7.6, 2.3);
  railGroup.add(railBeam);
  [-12, -4, 4, 12].forEach(x => {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 7.6, 12), matMachineGray);
    pillar.position.set(x, 3.8, -5.2);
    pillar.castShadow = true;
    railGroup.add(pillar);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 7.6), matMachineGray);
    arm.position.set(x, 7.55, -1.4);
    railGroup.add(arm);
  });
  // Moving OHT FOUP carrier
  const ohtCarrier = new THREE.Group();
  const ohtBody = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.72), matCleanWhite);
  ohtBody.castShadow = true;
  const ohtPod = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.52, 0.55), matBlueAccent);
  ohtPod.position.y = -0.52;
  ohtCarrier.add(ohtBody, ohtPod);
  ohtCarrier.position.set(-10, 7.3, 2.3);
  railGroup.add(ohtCarrier);
  scene.add(railGroup);

  // Helper to create station pedestal
  function makePedestal(x, z, w, d, h = 0.28) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matDarkSteel);
    base.position.set(x, h / 2, z);
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);
    scene.add(g);
    return g;
  }

  // Helper to build beam cylinder between two Vector3 points
  function makeBeam(p1, p2, radius, material) {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(radius, radius, len, 14);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.copy(p1).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  }

  // =========================================================================
  // STATION 1: COATER (涂胶旋涂机) at x = -10.2
  // =========================================================================
  const coaterGroup = new THREE.Group();
  coaterGroup.position.set(-10.2, 0, 0.2);
  makePedestal(-10.2, 0.2, 3.2, 3.2);

  const coaterBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 2.4), matCleanWhite);
  coaterBody.position.y = 1.18;
  coaterBody.castShadow = true;
  coaterGroup.add(coaterBody);

  const coaterBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.98, 0.45, 32, 1, true), matChrome);
  coaterBowl.position.set(0, 2.25, 0);
  coaterGroup.add(coaterBowl);

  const coaterWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.05, 32), matWafer);
  coaterWafer.position.set(0, 2.22, 0);
  // Resist coating film on top
  const resistFilm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.7, 0.7, 0.03, 32),
    new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.2, metalness: 0.3, transparent: true, opacity: 0.88 })
  );
  resistFilm.position.set(0, 0.04, 0);
  coaterWafer.add(resistFilm);
  // Radial indicator stripe so spin is visible
  const spinMark = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.02, 0.05), matChrome);
  spinMark.position.set(0.32, 0.055, 0);
  coaterWafer.add(spinMark);
  coaterGroup.add(coaterWafer);

  // Dispense nozzle arm
  const nozzleArm = new THREE.Group();
  const armPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 12), matDarkSteel);
  armPost.position.set(-0.95, 2.6, -0.7);
  const armBar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.09, 0.09), matChrome);
  armBar.position.set(-0.45, 3.05, -0.35);
  armBar.rotation.y = -0.58;
  const nozzleTip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 12), matBlueAccent);
  nozzleTip.rotation.x = Math.PI;
  nozzleTip.position.set(0, 2.9, 0);
  const resistDrop = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xec4899 })
  );
  resistDrop.position.set(0, 2.6, 0);
  nozzleArm.add(armPost, armBar, nozzleTip, resistDrop);
  coaterGroup.add(nozzleArm);

  const coaterHood = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.5, 2.3), matGlass);
  coaterHood.position.y = 2.85;
  coaterGroup.add(coaterHood);
  scene.add(coaterGroup);

  // =========================================================================
  // STATION 2: EUV SOURCE (LPP 锡液滴光源) at x = -5.5, z = -1.6
  // =========================================================================
  const sourceGroup = new THREE.Group();
  sourceGroup.position.set(-5.5, 0, -1.6);
  makePedestal(-5.5, -1.6, 3.6, 3.4);

  const vacuumVessel = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 2.7, 28), matMachineGray);
  vacuumVessel.rotation.z = Math.PI / 2;
  vacuumVessel.position.set(0, 2.4, 0);
  vacuumVessel.castShadow = true;
  sourceGroup.add(vacuumVessel);

  // Cutaway glass window on vessel
  const vesselWindow = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 1.6, 24), matGlass);
  vesselWindow.rotation.z = Math.PI / 2;
  vesselWindow.position.set(0, 2.4, 0.55);
  sourceGroup.add(vesselWindow);

  // Collector Bragg Mirror (concave dish)
  const collectorDish = new THREE.Mesh(new THREE.SphereGeometry(0.9, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.42), matMirror);
  collectorDish.rotation.z = -Math.PI / 2;
  collectorDish.position.set(-0.95, 2.4, 0);
  sourceGroup.add(collectorDish);

  // Tin droplet generator & falling droplets
  const tinNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.08, 0.9, 14), matDarkSteel);
  tinNozzle.position.set(0, 3.9, 0);
  sourceGroup.add(tinNozzle);

  const tinDroplets = [];
  for (let i = 0; i < 6; i++) {
    const drop = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.95, roughness: 0.1 })
    );
    drop.position.set(0, 3.4 - i * 0.35, 0);
    sourceGroup.add(drop);
    tinDroplets.push(drop);
  }

  // Plasma core flash
  const plasmaCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.92 })
  );
  plasmaCore.position.set(0, 2.4, 0);
  sourceGroup.add(plasmaCore);

  // CO2 Laser unit feeding into chamber
  const co2Box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 1.2), matDarkSteel);
  co2Box.position.set(-2.0, 2.4, 0);
  co2Box.castShadow = true;
  sourceGroup.add(co2Box);
  const co2Beam = makeBeam(new THREE.Vector3(-1.45, 2.4, 0), new THREE.Vector3(0, 2.4, 0), 0.045, matLaserRed);
  sourceGroup.add(co2Beam);

  // Vacuum Transfer Conduit from Source to EUV Scanner
  const conduit = makeBeam(new THREE.Vector3(-4.2, 2.4, -1.6), new THREE.Vector3(-1.6, 3.6, -0.5), 0.24, matChrome);
  scene.add(conduit);
  const conduitBeam = makeBeam(new THREE.Vector3(-5.5, 2.4, -1.6), new THREE.Vector3(-1.5, 3.7, -0.5), 0.07, matEuvBeam);
  scene.add(conduitBeam);
  scene.add(sourceGroup);

  // =========================================================================
  // STATION 3 & 4: EUV LITHOGRAPHY MAINFRAME (反射镜组 + 晶圆曝光) at x = -0.5
  // =========================================================================
  const euvGroup = new THREE.Group();
  euvGroup.position.set(-0.5, 0, 0);
  makePedestal(-0.5, 0, 4.6, 4.4, 0.36);

  // Structural steel frame (open front so mirrors & wafer stage are clearly visible!)
  const framePosts = [[-1.95, -1.8], [1.95, -1.8], [-1.95, 1.8], [1.95, 1.8]];
  framePosts.forEach(([px, pz]) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 6.2, 0.24), matCleanWhite);
    post.position.set(px, 3.45, pz);
    post.castShadow = true;
    euvGroup.add(post);
  });
  // Back panel & top crown
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(4.1, 6.2, 0.22), matMachineGray);
  backWall.position.set(0, 3.45, -1.85);
  backWall.castShadow = true;
  euvGroup.add(backWall);

  const topCrown = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.55, 3.9), matCleanWhite);
  topCrown.position.set(0, 6.6, 0);
  topCrown.castShadow = true;
  euvGroup.add(topCrown);

  const euvStripe = new THREE.Mesh(new THREE.BoxGeometry(4.22, 0.16, 3.92), matBlueAccent);
  euvStripe.position.set(0, 6.32, 0);
  euvGroup.add(euvStripe);

  // Status Beacon on top of EUV scanner
  const beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.42, 16), matAlarmBeacon);
  beaconMesh.position.set(1.55, 7.05, 1.45);
  euvGroup.add(beaconMesh);

  // Reflective Reticle (Mask) Stage at top-middle
  const reticleStage = new THREE.Group();
  const reticlePlate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 1.1), matDarkSteel);
  const reticleMirror = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 0.88), matMirror);
  reticleMirror.position.y = -0.07;
  reticleStage.add(reticlePlate, reticleMirror);
  reticleStage.position.set(0.35, 5.75, -0.35);
  euvGroup.add(reticleStage);

  // Zeiss Mo/Si Bragg Projection Mirrors (Zig-Zag optical path)
  const m1Pos = new THREE.Vector3(-1.0, 3.8, -0.5);
  const m2Pos = new THREE.Vector3(0.35, 5.65, -0.35); // Reticle
  const m3Pos = new THREE.Vector3(-0.75, 4.7, 0.45);
  const m4Pos = new THREE.Vector3(0.75, 3.7, 0.2);
  const m5Pos = new THREE.Vector3(0.0, 2.75, 0.45); // Final projection exit
  const waferHitPos = new THREE.Vector3(0.0, 1.65, 0.45);

  function addBraggMirror(pos, rotX, rotZ, r = 0.56) {
    const holder = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, 0.14, 28), matMirror);
    const backing = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.1, r * 1.1, 0.08, 28), matDarkSteel);
    backing.position.y = -0.09;
    holder.add(disc, backing);
    holder.position.copy(pos);
    holder.rotation.set(rotX, 0, rotZ);
    euvGroup.add(holder);
    return holder;
  }

  addBraggMirror(m1Pos, 0.35, -0.55, 0.52);
  addBraggMirror(m3Pos, -0.45, 0.6, 0.55);
  addBraggMirror(m4Pos, 0.4, -0.55, 0.58);
  // Final projection optics barrel
  const projBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.32, 0.72, 24), matDarkSteel);
  projBarrel.position.set(0.0, 2.65, 0.45);
  euvGroup.add(projBarrel);

  // EUV Zig-Zag Optical Beams
  const euvBeams = [
    makeBeam(m1Pos, m2Pos, 0.08, matEuvBeam),
    makeBeam(m2Pos, m3Pos, 0.08, matEuvBeam),
    makeBeam(m3Pos, m4Pos, 0.075, matEuvBeam),
    makeBeam(m4Pos, m5Pos, 0.065, matEuvBeam),
    makeBeam(m5Pos, waferHitPos, 0.09, matEuvBeam)
  ];
  euvBeams.forEach(b => euvGroup.add(b));

  // Dual Magnetic-Levitation Wafer Stage
  const waferStageGroup = new THREE.Group();
  const stageBase = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.55, 2.4), matMachineGray);
  stageBase.position.set(0, 0.75, 0.35);
  waferStageGroup.add(stageBase);

  const chuckStage = new THREE.Group();
  const chuck = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.05, 0.28, 36), matChrome);
  const scannerWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.06, 36), matWaferGlow);
  scannerWafer.position.y = 0.16;
  // Die grid lines on wafer
  const dieGridMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.45 });
  for (let i = -3; i <= 3; i++) {
    const l1 = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.01, 0.015), dieGridMat);
    l1.position.set(0, 0.195, i * 0.22);
    const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.01, 1.55), dieGridMat);
    l2.position.set(i * 0.22, 0.195, 0);
    chuckStage.add(l1, l2);
  }
  chuckStage.add(chuck, scannerWafer);
  chuckStage.position.set(0, 1.4, 0.45);
  waferStageGroup.add(chuckStage);

  // Glowing exposure slit footprint on wafer
  const slitGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.03, 0.14),
    new THREE.MeshBasicMaterial({ color: 0xd8b4fe })
  );
  slitGlow.position.set(0, 1.62, 0.45);
  euvGroup.add(waferStageGroup, slitGlow);

  // Front transparent safety glass panels (left/right side only)
  const sideGlassL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 5.8, 3.6), matGlass);
  sideGlassL.position.set(-1.95, 3.4, 0);
  const sideGlassR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 5.8, 3.6), matGlass);
  sideGlassR.position.set(1.95, 3.4, 0);
  euvGroup.add(sideGlassL, sideGlassR);
  scene.add(euvGroup);

  // =========================================================================
  // STATION 5: DEVELOPER (显影烘烤台) at x = 4.6
  // =========================================================================
  const devGroup = new THREE.Group();
  devGroup.position.set(4.6, 0, 0.3);
  makePedestal(4.6, 0.3, 3.1, 3.0);

  const devBase = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.7, 2.3), matCleanWhite);
  devBase.position.y = 1.13;
  devBase.castShadow = true;
  devGroup.add(devBase);

  const devWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.06, 32), matWafer);
  devWafer.position.set(0, 2.08, 0);
  devGroup.add(devWafer);

  // Spray bar oscillating over wafer
  const sprayBar = new THREE.Group();
  const barMesh = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 0.12), matBlueAccent);
  barMesh.position.set(0, 2.68, 0);
  const sprayCurtain = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, 0.56),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
  );
  sprayCurtain.position.set(0, 2.38, 0);
  sprayBar.add(barMesh, sprayCurtain);
  devGroup.add(sprayBar);

  const devGlass = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 2.2), matGlass);
  devGlass.position.y = 2.68;
  devGroup.add(devGlass);
  scene.add(devGroup);

  // =========================================================================
  // STATION 6: PLASMA ETCHER (ICP 等离子刻蚀机) at x = 9.0
  // =========================================================================
  const etchGroup = new THREE.Group();
  etchGroup.position.set(9.0, 0, 0.2);
  makePedestal(9.0, 0.2, 3.2, 3.2);

  const etchBase = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.28, 1.4, 28), matDarkSteel);
  etchBase.position.y = 0.98;
  etchBase.castShadow = true;
  etchGroup.add(etchBase);

  const etchChamber = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.7, 28), matGlass);
  etchChamber.position.y = 2.52;
  etchGroup.add(etchChamber);

  const plasmaGlowMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 1.25, 24), matPlasma);
  plasmaGlowMesh.position.y = 2.52;
  etchGroup.add(plasmaGlowMesh);

  const etchWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 32), matWafer);
  etchWafer.position.y = 1.85;
  etchGroup.add(etchWafer);

  // RF Coil Rings around chamber
  for (let i = 0; i < 3; i++) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.055, 12, 32), matChrome);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 2.15 + i * 0.38;
    etchGroup.add(coil);
  }

  const etchCap = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.45, 28), matCleanWhite);
  etchCap.position.y = 3.6;
  etchCap.castShadow = true;
  etchGroup.add(etchCap);
  scene.add(etchGroup);

  // =========================================================================
  // STATION 7: ION IMPLANTER (离子注入机) at x = 13.5
  // =========================================================================
  const impGroup = new THREE.Group();
  impGroup.position.set(13.5, 0, 0.2);
  makePedestal(13.5, 0.2, 3.4, 3.2);

  const impAccel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 2.2, 20), matMachineGray);
  impAccel.rotation.z = Math.PI / 2;
  impAccel.position.set(-0.75, 2.5, -0.6);
  impAccel.castShadow = true;
  impGroup.add(impAccel);

  // Bending magnet arc
  const magnetBox = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.4, 1.4), matBlueAccent);
  magnetBox.position.set(0.35, 2.4, -0.4);
  magnetBox.castShadow = true;
  impGroup.add(magnetBox);

  // End station with tilted target wafer
  const impEnd = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 1.6), matCleanWhite);
  impEnd.position.set(0.55, 1.4, 0.85);
  impEnd.castShadow = true;
  impGroup.add(impEnd);

  const impWafer = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.06, 32), matWaferGlow);
  impWafer.rotation.x = Math.PI / 2 - 0.18;
  impWafer.position.set(0.55, 2.1, 1.68);
  impGroup.add(impWafer);

  const ionBeam = makeBeam(
    new THREE.Vector3(0.55, 2.4, -0.1),
    new THREE.Vector3(0.55, 2.1, 1.62),
    0.07,
    new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.8 })
  );
  impGroup.add(ionBeam);
  scene.add(impGroup);

  // Inter-station Wafer Transfer Conveyors
  const conveyorPairs = [[-8.6, -2.8], [1.8, 3.2], [6.0, 7.6], [10.4, 12.0]];
  conveyorPairs.forEach(([x1, x2]) => {
    const len = x2 - x1;
    const track = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.85), matMachineGray);
    track.position.set((x1 + x2) / 2, 1.35, 0.35);
    track.castShadow = true;
    scene.add(track);
  });

  // Animated Photon / Ion Particle Stream
  const pCount = 90;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    pPos[i * 3] = -5.5 + Math.random() * 6;
    pPos[i * 3 + 1] = 1.6 + Math.random() * 4.2;
    pPos[i * 3 + 2] = -1.5 + Math.random() * 2.2;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({ color: 0xc084fc, size: 0.13, transparent: true, opacity: 0.9 });
  const photonParticles = new THREE.Points(pGeo, pMat);
  scene.add(photonParticles);

  // =========================================================================
  // 5. 3D FLOATING LABELS (CLICKABLE TO SWITCH STATION)
  // =========================================================================
  const LABEL_NODES = [
    { id: 'coater', title: '① 涂胶旋涂', sub: '30 nm 均一光刻胶', pos: new THREE.Vector3(-10.2, 3.9, 0.2) },
    { id: 'source', title: '② EUV 光源', sub: '13.5 nm 锡等离子体', pos: new THREE.Vector3(-5.5, 4.4, -1.6) },
    { id: 'optics', title: '③ 反射镜组', sub: 'Mo/Si 40层布拉格镜', pos: new THREE.Vector3(-0.5, 6.2, -0.3) },
    { id: 'scanner', title: '④ 晶圆曝光', sub: '3nm 双工件台扫描', pos: new THREE.Vector3(-0.5, 2.3, 2.1) },
    { id: 'developer', title: '⑤ 显影烘烤', sub: 'TMAH 溶解曝光区', pos: new THREE.Vector3(4.6, 3.8, 0.3) },
    { id: 'etcher', title: '⑥ 等离子刻蚀', sub: 'ICP 垂直微雕沟槽', pos: new THREE.Vector3(9.0, 4.2, 0.2) },
    { id: 'implanter', title: '⑦ 离子注入', sub: 'B⁺/P⁺ 掺杂与良率检', pos: new THREE.Vector3(13.5, 3.7, 0.5) }
  ];

  const labelsLayer = document.getElementById('labels-layer');
  const labelEls = {};
  LABEL_NODES.forEach(node => {
    const el = document.createElement('div');
    el.className = 'label-3d';
    el.innerHTML = `<div class="l-title">${node.title}</div><div class="l-sub">${node.sub}</div>`;
    el.addEventListener('click', () => {
      stopDemo();
      selectStage(node.id);
    });
    labelsLayer.appendChild(el);
    labelEls[node.id] = el;
  });

  // =========================================================================
  // 6. LIGHTWEIGHT ORBIT CAMERA WITH SMOOTH TWEENING
  // =========================================================================
  const camState = {
    target: new THREE.Vector3(-0.5, 2.1, 0.5),
    desiredTarget: new THREE.Vector3(-0.5, 2.1, 0.5),
    pos: new THREE.Vector3(0.4, 4.6, 8.0),
    desiredPos: new THREE.Vector3(0.4, 4.6, 8.0),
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
    camState.lastX = e.clientX;
    camState.lastY = e.clientY;
    camState.manualOverride = true;
    if (state.demoPlaying) stopDemo();
  });
  window.addEventListener('pointerup', () => {
    camState.dragging = false;
    camState.panning = false;
  });
  window.addEventListener('pointermove', e => {
    if (!camState.dragging && !camState.panning) return;
    const dx = e.clientX - camState.lastX;
    const dy = e.clientY - camState.lastY;
    camState.lastX = e.clientX;
    camState.lastY = e.clientY;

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
      camState.target.add(panVec);
      camState.pos.add(panVec);
      camState.desiredTarget.copy(camState.target);
      camState.desiredPos.copy(camState.pos);
    }
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    camState.manualOverride = true;
    const offset = camState.pos.clone().sub(camState.target);
    const scale = e.deltaY > 0 ? 1.09 : 0.92;
    const newLen = Math.max(3.2, Math.min(38, offset.length() * scale));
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
    const W = waferCanvas.width;
    const H = waferCanvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const R = W * 0.44;
    wCtx.clearRect(0, 0, W, H);

    // Wafer silicon circle
    wCtx.beginPath();
    wCtx.arc(cx, cy, R, 0, Math.PI * 2);
    wCtx.fillStyle = '#0f172a';
    wCtx.fill();
    wCtx.lineWidth = 2;
    wCtx.strokeStyle = '#64748b';
    wCtx.stroke();

    const cell = 7;
    let idx = 0;
    for (let y = cy - R + 4; y < cy + R - 4; y += cell) {
      for (let x = cx - R + 4; x < cx + R - 4; x += cell) {
        const dx = x + cell / 2 - cx;
        const dy = y + cell / 2 - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > R - 4) continue;
        idx++;
        // Deterministic hash so die map updates smoothly with yield
        const hash = ((idx * 2654435761) % 1000) / 10;
        const edgeBias = (dist / R) * 14;
        const isGood = (hash + edgeBias * 0.5) < yieldPct;
        wCtx.fillStyle = isGood ? '#10b981' : '#ef4444';
        wCtx.fillRect(x, y, cell - 1.5, cell - 1.5);
      }
    }
    // Wafer notch
    wCtx.beginPath();
    wCtx.arc(cx, cy + R, 3, Math.PI, 0);
    wCtx.fillStyle = '#ffffff';
    wCtx.fill();
  }

  function drawMicroscopic(t, metrics) {
    const W = microCanvas.width;
    const H = microCanvas.height;
    mCtx.clearRect(0, 0, W, H);

    // Dark lab grid backdrop
    mCtx.fillStyle = '#09111f';
    mCtx.fillRect(0, 0, W, H);
    mCtx.strokeStyle = 'rgba(148,163,184,0.08)';
    mCtx.lineWidth = 1;
    for (let x = 0; x < W; x += 24) { mCtx.beginPath(); mCtx.moveTo(x, 0); mCtx.lineTo(x, H); mCtx.stroke(); }
    for (let y = 0; y < H; y += 24) { mCtx.beginPath(); mCtx.moveTo(0, y); mCtx.lineTo(W, y); mCtx.stroke(); }

    const st = state.stage;
    const isBad = metrics.yieldPct < 70;

    if (st === 'source') {
      // CO2 laser pulses hitting Sn droplet -> EUV burst
      const phase = (t * 1.4) % 1;
      mCtx.fillStyle = '#94a3b8';
      mCtx.font = '10px sans-serif';
      mCtx.fillText('CO₂ 激光双脉冲', 12, 20);
      mCtx.fillText('13.5nm EUV 等离子辐射', 195, 20);

      // Laser beam from left
      mCtx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
      mCtx.lineWidth = phase > 0.35 && phase < 0.7 ? 5 : 2;
      mCtx.beginPath(); mCtx.moveTo(0, H / 2); mCtx.lineTo(W * 0.48, H / 2); mCtx.stroke();

      // Sn droplet morphing from sphere -> pancake -> plasma burst
      const cx = W * 0.5;
      const cy = H * 0.5;
      if (phase < 0.45) {
        mCtx.fillStyle = '#e2e8f0';
        mCtx.beginPath();
        mCtx.ellipse(cx, cy, 10 - phase * 8, 10 + phase * 18, 0, 0, Math.PI * 2);
        mCtx.fill();
      } else {
        const burstR = (phase - 0.45) * 140;
        const grad = mCtx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(8, burstR));
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.3, '#c084fc');
        grad.addColorStop(0.7, 'rgba(124,58,237,0.35)');
        grad.addColorStop(1, 'rgba(124,58,237,0)');
        mCtx.fillStyle = grad;
        mCtx.beginPath(); mCtx.arc(cx, cy, burstR, 0, Math.PI * 2); mCtx.fill();
      }
      return;
    }

    if (st === 'optics') {
      // 40-layer Mo/Si Bragg multilayer mirror
      const baseY = 122;
      for (let i = 0; i < 8; i++) {
        mCtx.fillStyle = i % 2 === 0 ? '#64748b' : '#cbd5e1';
        mCtx.fillRect(20, baseY + i * 7, W - 40, 6);
      }
      mCtx.fillStyle = '#e2e8f0';
      mCtx.font = '10px sans-serif';
      mCtx.fillText('Mo/Si 交替镀膜 (每周期 6.9 nm)', 24, 184);
      // Incident & reflected EUV waves
      for (let k = 0; k < 4; k++) {
        const off = ((t * 60 + k * 28) % 110);
        const xHit = 90 + k * 42;
        mCtx.strokeStyle = '#c084fc';
        mCtx.lineWidth = 2;
        mCtx.beginPath(); mCtx.moveTo(xHit - 75, 20); mCtx.lineTo(xHit, baseY + k * 5); mCtx.lineTo(xHit + 75, 20); mCtx.stroke();
        mCtx.fillStyle = '#f5d0fe';
        mCtx.beginPath();
        mCtx.arc(xHit - 75 + off * 0.68, 20 + off * 0.9, 3, 0, Math.PI * 2);
        mCtx.fill();
      }
      return;
    }

    if (st === 'coater') {
      // Silicon substrate + spreading photoresist
      mCtx.fillStyle = '#334155';
      mCtx.fillRect(16, 134, W - 32, 40);
      const spread = 0.55 + 0.45 * Math.sin(t * 2.2) * 0.15;
      const filmH = Math.max(14, Math.min(48, 30 * (3000 / state.spinRpm)));
      mCtx.fillStyle = 'rgba(236, 72, 153, 0.82)';
      mCtx.fillRect(16, 134 - filmH, (W - 32) * spread, filmH);
      mCtx.fillStyle = '#f8fafc';
      mCtx.font = '11px sans-serif';
      mCtx.fillText(`光刻胶膜厚 ≈ ${filmH.toFixed(1)} nm  (${state.spinRpm} RPM)`, 22, 26);
      mCtx.fillStyle = '#94a3b8';
      mCtx.fillText('单晶硅衬底 (Si)', 22, 158);
      return;
    }

    // Default / Scanner / Developer / Etcher / Implanter / Overview: Nano-Line Cross-Section
    // Silicon substrate
    mCtx.fillStyle = '#334155';
    mCtx.fillRect(14, 138, W - 28, 38);
    mCtx.fillStyle = '#94a3b8';
    mCtx.font = '10px sans-serif';
    mCtx.fillText('Si 晶圆衬底', 20, 162);

    // Mask / Photons on top for Scanner
    if (st === 'scanner' || st === 'overview') {
      mCtx.fillStyle = '#475569';
      [14, 108, 206, 294].forEach(mx => mCtx.fillRect(mx, 14, 34, 10));
      // EUV photons falling through slits
      const slits = [66, 162, 256];
      slits.forEach((sx, si) => {
        const grad = mCtx.createLinearGradient(sx, 24, sx, 138);
        grad.addColorStop(0, 'rgba(168,85,247,0.55)');
        grad.addColorStop(1, isBad ? 'rgba(239,68,68,0.45)' : 'rgba(168,85,247,0.12)');
        const spreadW = 24 + Math.abs(state.defocus) * 0.55;
        mCtx.fillStyle = grad;
        mCtx.beginPath();
        mCtx.moveTo(sx - 12, 24);
        mCtx.lineTo(sx + 12, 24);
        mCtx.lineTo(sx + spreadW, 138);
        mCtx.lineTo(sx - spreadW, 138);
        mCtx.closePath();
        mCtx.fill();

        // Animated photon dots
        for (let p = 0; p < 3; p++) {
          const py = 26 + ((t * 95 + p * 36 + si * 19) % 105);
          mCtx.fillStyle = '#f5d0fe';
          mCtx.beginPath(); mCtx.arc(sx + Math.sin(py * 0.2) * 4, py, 2.5, 0, Math.PI * 2); mCtx.fill();
        }
      });
    }

    // 4 Resist / FinFET pillars showing real-time CD, collapse, bridging, or overlay shift
    const pillars = [31, 125, 223, 308];
    const shift = (state.overlay - 1.2) * 2.6;
    const collapseTilt = state.dose >= 50 ? 0.34 : 0;
    const bridgeFill = state.dose <= 22 || Math.abs(state.defocus) >= 35;

    pillars.forEach((px, idx) => {
      const w = Math.max(10, Math.min(44, metrics.cd * 9.5));
      const h = st === 'etcher' ? 62 : 52;
      mCtx.save();
      mCtx.translate(px + shift, 138);
      if (collapseTilt > 0) mCtx.rotate((idx % 2 === 0 ? 1 : -1) * collapseTilt);
      mCtx.fillStyle = st === 'etcher' ? '#38bdf8' : (isBad ? '#f87171' : '#ec4899');
      mCtx.fillRect(-w / 2, -h, w, h);
      mCtx.restore();
    });

    // Show residual resist bridge if underexposed or defocused
    if (bridgeFill) {
      mCtx.fillStyle = 'rgba(239, 68, 68, 0.55)';
      mCtx.fillRect(30, 120, W - 60, 18);
    }

    // Etcher / Implanter ions raining down
    if (st === 'etcher' || st === 'implanter') {
      const ionColor = st === 'etcher' ? '#38bdf8' : '#34d399';
      for (let i = 0; i < 12; i++) {
        const ix = 32 + i * 25;
        const iy = 22 + ((t * 130 + i * 29) % 128);
        mCtx.fillStyle = ionColor;
        mCtx.beginPath(); mCtx.arc(ix, iy, 2.6, 0, Math.PI * 2); mCtx.fill();
      }
    }

    // Status stamp inside microscopic view
    mCtx.fillStyle = isBad ? '#ef4444' : '#34d399';
    mCtx.font = 'bold 11px sans-serif';
    const stamp = state.dose >= 50 ? '× 线条倒塌 / 过曝' : (state.dose <= 22 ? '× 欠曝残胶桥接' : (Math.abs(state.defocus) >= 35 ? '× 离焦边缘模糊' : (state.overlay >= 5.5 ? '× 套刻偏位短路' : `✓ 线宽 ${metrics.cd.toFixed(1)} nm 清晰`)));
    mCtx.fillText(stamp, 14, H - 10);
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
      const input = wrap.querySelector('input');
      input.addEventListener('input', e => {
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

    // Sync slider displays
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

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.stage === stageId);
    });
    Object.keys(labelEls).forEach(k => {
      labelEls[k].classList.toggle('active', k === stageId);
    });

    setCameraGoal(st.camPos, st.camTarget);
    renderControls();
    syncMetricsUI();
    if (!silent) playClickSfx(540);
  }

  // Nav clicks
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      stopDemo();
      selectStage(btn.dataset.stage);
    });
  });

  // Aspect ratio switcher
  document.querySelectorAll('.aspect-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.aspect-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.body.className = `aspect-${btn.dataset.aspect}`;
      setTimeout(handleResize, 40);
      setTimeout(handleResize, 300);
      playClickSfx(660);
    });
  });

  // Run / Pause
  const btnToggleRun = document.getElementById('btn-toggle-run');
  btnToggleRun.addEventListener('click', () => {
    state.running = !state.running;
    btnToggleRun.textContent = state.running ? '⏸ 暂停产线' : '▶ 启动产线';
    syncMetricsUI();
    playClickSfx(480);
  });

  // One-click Fault Test (Douyin Hook)
  document.getElementById('btn-trigger-fault').addEventListener('click', () => {
    stopDemo();
    selectStage('scanner', true);
    state.dose = state.dose >= 50 ? 36 : 58;
    syncMetricsUI();
  });

  // SFX Toggle
  const btnSfx = document.getElementById('btn-sfx');
  btnSfx.addEventListener('click', () => {
    state.sfx = !state.sfx;
    btnSfx.classList.toggle('active', state.sfx);
    btnSfx.textContent = state.sfx ? '🔊 音效' : '🔇 静音';
  });

  // Reset
  document.getElementById('btn-reset').addEventListener('click', () => {
    stopDemo();
    Object.assign(state, { ...DEFAULTS, time: state.time, demoPlaying: false, demoTimer: 0 });
    btnToggleRun.textContent = '⏸ 暂停产线';
    selectStage('scanner');
  });

  // Fullscreen
  document.getElementById('btn-fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // =========================================================================
  // 9. CHOREOGRAPHED DOUYIN AUTO-TOUR (22s TIGHT RHYTHM LIKE REFERENCE)
  // =========================================================================
  const TOUR_SCRIPT = [
    { t: 0.0, stage: 'scanner', tag: '开场钩子', text: '把 EUV 曝光剂量拉高到 58 mJ/cm²，3nm 晶圆会发生什么？', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 1.6, stage: 'scanner', tag: '过曝警报', text: '超出工艺窗口！纳米线条瞬间倒塌桥接，良率暴跌至 10% 以下', dose: 58, defocus: 0, overlay: 1.2 },
    { t: 4.4, stage: 'scanner', tag: '精准回调', text: '回调至 36 mJ/cm² 最佳剂量，良率立刻恢复 96%+', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 6.5, stage: 'overview', tag: '全景总览', text: '走进 3nm EUV 超净间：六大核心工段全线联动', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 9.2, stage: 'coater', tag: '01 涂胶', text: '3000 RPM 高速离心旋涂，铺出仅 30nm 厚的均匀光刻胶', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 11.4, stage: 'source', tag: '02 光源', text: 'CO₂ 激光每秒轰击 50,000 颗液态锡滴，点亮 13.5nm 极紫外光', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 13.8, stage: 'optics', tag: '03 反射镜', text: '玻璃会吸收 EUV！只能用 40 层 Mo/Si 超光滑反射镜 4:1 缩印', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 16.2, stage: 'developer', tag: '04 显影', text: 'TMAH 显影液冲走曝光断键区，显露出清晰的三维纳米沟槽', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 18.4, stage: 'etcher', tag: '05 刻蚀', text: '高频等离子体垂直轰击硅片，雕出深宽比 10:1 的纳米鳍片', dose: 36, defocus: 0, overlay: 1.2 },
    { t: 20.6, stage: 'implanter', tag: '06 注入', text: '高能离子注入掺杂并终检良率，一颗 3nm 芯片就此诞生！', dose: 36, defocus: 0, overlay: 1.2 }
  ];

  const btnDemo = document.getElementById('btn-demo');
  const elTourCaption = document.getElementById('tour-caption');
  const elTourTag = document.getElementById('tour-step-tag');
  const elTourText = document.getElementById('tour-caption-text');
  let lastTourStep = -1;

  function startDemo() {
    state.demoPlaying = true;
    state.demoTimer = 0;
    state.running = true;
    lastTourStep = -1;
    btnDemo.classList.add('playing');
    btnDemo.textContent = '⏹ 停止演示';
    elTourCaption.classList.remove('hidden');
    playClickSfx(620);
  }

  function stopDemo() {
    if (!state.demoPlaying) return;
    state.demoPlaying = false;
    btnDemo.classList.remove('playing');
    btnDemo.textContent = '▶ 抖音自动演示';
    elTourCaption.classList.add('hidden');
  }

  btnDemo.addEventListener('click', () => {
    if (state.demoPlaying) stopDemo();
    else startDemo();
  });

  function updateDemo(dt) {
    if (!state.demoPlaying) return;
    state.demoTimer += dt;
    if (state.demoTimer > 23.2) {
      stopDemo();
      return;
    }
    let stepIdx = 0;
    for (let i = 0; i < TOUR_SCRIPT.length; i++) {
      if (state.demoTimer >= TOUR_SCRIPT[i].t) stepIdx = i;
    }
    if (stepIdx !== lastTourStep) {
      lastTourStep = stepIdx;
      const item = TOUR_SCRIPT[stepIdx];
      elTourTag.textContent = item.tag;
      elTourText.textContent = item.text;
      if (state.stage !== item.stage) selectStage(item.stage, true);
    }
    // Smoothly ramp dose during the opening hook
    if (state.demoTimer >= 0.8 && state.demoTimer < 2.2) {
      const p = (state.demoTimer - 0.8) / 1.4;
      state.dose = Math.round(36 + p * 22);
      syncMetricsUI();
    } else if (state.demoTimer >= 3.8 && state.demoTimer < 4.7) {
      const p = (state.demoTimer - 3.8) / 0.9;
      state.dose = Math.round(58 - p * 22);
      syncMetricsUI();
    }
  }

  // =========================================================================
  // 10. ANIMATION LOOP & RESIZE
  // =========================================================================
  const canvasWrap = document.getElementById('canvas-wrap');
  function handleResize() {
    const w = canvasWrap.clientWidth || window.innerWidth;
    const h = canvasWrap.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  function updateLabels() {
    const w = canvasWrap.clientWidth;
    const h = canvasWrap.clientHeight;
    LABEL_NODES.forEach(node => {
      const el = labelEls[node.id];
      const projected = node.pos.clone().project(camera);
      if (projected.z > 1) {
        el.style.opacity = '0';
        return;
      }
      const x = (projected.x * 0.5 + 0.5) * w;
      const y = (-projected.y * 0.5 + 0.5) * h;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      // Hide distant/cluttered labels when zoomed into another station
      const show = state.stage === 'overview' || state.stage === node.id || (state.stage === 'scanner' && node.id === 'optics');
      el.style.opacity = show ? '1' : '0.28';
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

      // OHT carrier cruising along overhead rail
      ohtCarrier.position.x = -10.5 + ((t * 2.2) % 24.5);

      // Coater spin & resist droplet
      coaterWafer.rotation.y += dt * (state.spinRpm / 160);
      resistDrop.position.y = 2.86 - ((t * 1.8) % 0.62);

      // EUV Source tin droplets & plasma pulse
      tinDroplets.forEach((d, idx) => {
        d.position.y = 3.6 - ((t * 3.8 + idx * 0.35) % 2.1);
      });
      const pulse = 0.8 + 0.45 * Math.sin(t * 26);
      plasmaCore.scale.setScalar(pulse * (state.laserKw / 30));
      euvPointLight.intensity = (1.8 + 0.8 * Math.sin(t * 18)) * (state.dose / 36);

      // EUV Scanner wafer stage scanning motion & reticle counter-scan
      const scanZ = Math.sin(t * 2.2) * 0.32;
      const scanX = Math.cos(t * 1.1) * 0.28;
      chuckStage.position.z = 0.45 + scanZ;
      chuckStage.position.x = scanX;
      reticleStage.position.z = -0.35 - scanZ * 0.5;
      slitGlow.scale.x = 0.9 + 0.2 * Math.sin(t * 14);

      // Developer spray bar sweep
      sprayBar.position.z = Math.sin(t * 2.8) * 0.62;

      // Plasma etcher pulsing glow
      const etchIntensity = 0.45 + 0.25 * Math.sin(t * 12) * (state.etchPower / 650);
      matPlasma.opacity = Math.min(0.88, Math.max(0.25, etchIntensity));
      plasmaGlowMesh.scale.y = 0.95 + 0.05 * Math.sin(t * 10);

      // Ion implanter beam shimmer
      ionBeam.material.opacity = 0.55 + 0.35 * Math.sin(t * 16);

      // Floating photon particles
      const arr = photonParticles.geometry.attributes.position.array;
      for (let i = 0; i < pCount; i++) {
        arr[i * 3 + 1] -= dt * 0.85;
        if (arr[i * 3 + 1] < 1.55) arr[i * 3 + 1] = 5.75;
      }
      photonParticles.geometry.attributes.position.needsUpdate = true;
    }

    // Alarm visual feedback on 3D scanner beacon & wafer glow
    if (isAlarm) {
      const flash = 0.5 + 0.5 * Math.sin(now * 0.016);
      matAlarmBeacon.color.setHex(0xef4444);
      matAlarmBeacon.emissive.setHex(0xdc2626);
      matAlarmBeacon.emissiveIntensity = 0.8 + flash * 1.6;
      alarmLight.intensity = flash * 3.2;
      matWaferGlow.emissive.setHex(0xdc2626);
      matWaferGlow.emissiveIntensity = 0.5 + flash * 0.7;
    } else {
      matAlarmBeacon.color.setHex(0x22c55e);
      matAlarmBeacon.emissive.setHex(0x16a34a);
      matAlarmBeacon.emissiveIntensity = 0.5;
      alarmLight.intensity = 0;
      matWaferGlow.emissive.setHex(0x6d28d9);
      matWaferGlow.emissiveIntensity = 0.45;
    }

    // Smooth camera tween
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

  // Expose debug helper for automated Playwright verification
  window.__EUV_APP = { selectStage, startDemo, stopDemo, state, syncMetricsUI };

  // Initialize directly on the high-impact EUV Scanner hook
  selectStage('scanner', true);
  requestAnimationFrame(animate);
})();
