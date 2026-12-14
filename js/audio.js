/**
 * @file audio.js — 背景音乐播放器
 *
 * 仓库不附带音频文件；发行包是否附带取决于发布者。音源路径硬编码在
 * index.html 的 <audio id="bgm" src="music/bgm.flac">；用户自行把音频放进
 * music/ 并命名成 bgm.flac 即可，操作步骤见 music/README.md。
 *
 * 本模块只负责播放策略，不碰音源本身。循环交给 <audio loop>；自动播放容错
 * 在 Wallpaper Engine 的 CEF 里不需要，普通浏览器预览可能按 Chromium 策略
 * 拒绝 play()。被拦时不弹提示、不抛异常，改为静默退避重试（1s → 30s 封顶），
 * 并在壁纸页面收到用户交互、窗口重新聚焦 / 重新可见时再试一次。壁纸上不该
 * 出现"点击播放"的提示，所以全程无声失败。开 / 关音乐时对 volume 做短斜坡，
 * 避免"啪"地切入或切断。
 *
 * 没有音频文件是预期状态，不是故障：project.json 的 custommusic 默认关闭，
 * 只有引擎回传 true 后才会第一次 play()；若文件缺失，浏览器网络层会打一条
 * 404，模块随后停止重试并提示一次，壁纸其余部分照常运行。
 *
 * <audio preload="none"> 仍然保留：它避免 HTML 解析阶段就请求文件，真正的
 * 首次请求发生在引擎回传属性之后。普通浏览器没有引擎回调，用 ?bgm=on 调试；
 * 否则模块内开关保持关闭。
 *
 * 与 particles.js 一样，缺少 <audio> 时模块必须能成功求值：它是入口
 * settings.js 的依赖，抛异常会连带打死属性桥。
 *
 * 属性（project.json）：
 *   custommusic  — 背景音乐开关（bool, 默认 false）
 *   customvolume — 音量（slider, 0–100, 默认 35）
 *
 * @module audio
 */

/* ————————————————————————————————————————————
 *  DOM 引用
 * ———————————————————————————————————————————— */

/** @type {?HTMLAudioElement} */
const audio = /** @type {?HTMLAudioElement} */ (document.getElementById('bgm'));

if (!audio) {
  console.warn('[audio] 未找到 #bgm，背景音乐已禁用（不影响其它层）');
}

/* ————————————————————————————————————————————
 *  参数
 * ———————————————————————————————————————————— */

/** @type {number} 淡入 / 淡出总时长（ms）：开关音乐用，长到不打断情绪。 */
const FADE_MS = 1200;

/** @type {number} 音量跟随时长（ms）：拖属性面板的音量滑块时用——短到跟手，长到不爆音。 */
const VOLUME_MS = 140;

/** @type {number} 淡入 / 淡出步进（ms）：约一帧 60Hz；1.2s 内约 75 步。 */
const FADE_STEP_MS = 16;

/** @type {number} 音量滑块步进（ms）：140ms 斜坡用更细的步进，避免大跳出现台阶声。 */
const VOLUME_STEP_MS = 6;

/** @type {number} 淡入淡出的动态范围（dB）：0 音量按这个下限参与插值，避免 log(0)。 */
const FADE_FLOOR_DB = -60;

/** @type {number} 自动播放被拦截后的重试起点（ms）。 */
const RETRY_MIN_MS = 1000;

/** @type {number} 自动播放被拦截后的重试上限（ms）。 */
const RETRY_MAX_MS = 30000;

/**
 * @type {boolean} 本地调试用：直接用浏览器打开 index.html 时没有引擎回传属性，
 * 模块内开关保持关闭、听不到效果。加 ?bgm=on 手动开启。
 */
const DEV_AUTOPLAY = new URLSearchParams(location.search).get('bgm') === 'on';

/* ————————————————————————————————————————————
 *  状态
 * ———————————————————————————————————————————— */

/** @type {number} 目标音量 0–1（由 customvolume 的 0–100 换算而来）。 */
let _volume = 0.35;

/**
 * @type {boolean} 用户是否希望播放；false 时所有重试直接让路，不再消耗定时器。
 *
 * 模块初始值来自 DEV_AUTOPLAY（默认 false），**不是 project.json 的最终默认值**：
 * project.json 的 custommusic 默认 false，但必须等引擎回调才能确定用户保存的
 * 选择；在回调前主动 play() 会违背用户的保存值，也会在没有 bgm.flac 时提前
 * 打一条 404。引擎回传 true 后 setMusicEnabled() 才 play()。默认关闭时没有
 * 文件不会发起请求；用户手动开启后若文件缺失，这一次请求会产生一条浏览器
 * 404，error 处理器会停止重试并只提示一次。
 */
let _enabled = DEV_AUTOPLAY;

/** @type {number} 音量斜坡定时器；0 表示未排程。 */
let _rampTimer = 0;

/** @type {number} 自动播放重试定时器；0 表示未排程。 */
let _retryTimer = 0;

/** @type {number} 当前重试间隔（ms），成功后复位。 */
let _retryDelay = RETRY_MIN_MS;

/** @type {boolean} 音频文件本身不可用（缺失 / 解码失败）；此时重试没有意义。 */
let _unavailable = false;

/**
 * @type {boolean} 播放是否已真正开始（play() Promise 已 resolve 且未暂停）。
 *
 * 不能用 `!audio.paused` 代替：audio.play() 会同步把 paused 置为 false，
 * 但此时资源可能仍在加载，还没有任何声音。加载期间的音量调整只记录目标值，
 * 等淡入真正开始时再按目标值走完整斜坡。
 */
let _started = false;

/**
 * 关闭状态下先把音量压到 0：避免页面加载时从 HTMLMediaElement 默认的
 * volume = 1 起一条没有意义的 fade-out，也减少旧 ramp 与 play() 的竞态窗口。
 */
if (audio && !_enabled) {
  audio.volume = 0;
}

/* ————————————————————————————————————————————
 *  内部实现
 * ———————————————————————————————————————————— */

/**
 * 把音量钳制到 0–1。
 *
 * @param {number} v - 任意音量值。
 * @returns {number} 合法音量。
 */
function clampVolume(v) {
  return Math.min(1, Math.max(0, v));
}

/**
 * 音量 → 分贝：0 音量钳到 FADE_FLOOR_DB（log(0) 无定义）。
 *
 * @param {number} v - 音量 0–1。
 * @returns {number} 分贝值。
 */
function volumeToDb(v) {
  return v > 0 ? 20 * Math.log10(v) : FADE_FLOOR_DB;
}

/**
 * 分贝 → 音量。
 *
 * @param {number} db - 分贝值。
 * @returns {number} 音量 0–1（可能略小于 1，调用方自行钳制）。
 */
function volumeFromDb(db) {
  return 10 ** (db / 20);
}

/**
 * 把音量斜坡到目标值。
 *
 * 插值在**分贝域**做，而不是线性插值幅度：人耳对响度的感知近似对数，线性
 * amplitude 斜坡的听感是"前快后慢"——走完一半时间就已经到 -6 dB（听起来接近
 * 满音量），后一半时间只是在补最后那 6 dB。按 dB 等速推进才是均匀的呼吸感。
 *
 * 进度按 performance.now() 的真实时间来算，而不是"每次 tick 加一格"：
 * 定时器会漂移，页面进入后台时更会被节流到每秒一次——按步数走的斜坡在那种
 * 情况下会把 1.2s 的淡入拖成几十秒。按时间算则只是台阶变粗，时长不变。
 *
 * 斜坡用 setInterval 而非 rAF：壁纸窗口失焦时 rAF 会被直接停掉，音量会卡在
 * 斜坡中途（听感上等于"开了没声"）。
 *
 * @param {number} target - 目标音量 0–1。
 * @param {number} ms - 斜坡时长。
 * @param {() => void} [onDone] - 斜坡走完后的回调。
 * @param {number} [stepMs] - 更新步进（ms）；长淡入用 16ms，短音量斜坡用 6ms。
 * @returns {void}
 */
function rampTo(target, ms, onDone, stepMs = FADE_STEP_MS) {
  if (!audio) {
    return;
  }

  clearInterval(_rampTimer);
  _rampTimer = 0;

  const to = clampVolume(target);
  const fromDb = volumeToDb(audio.volume);
  const toDb = volumeToDb(to);

  // 同值时没必要跑一条空斜坡；0→0 还会在过程中写入 0.001（-60 dB），
  // 到最后一步才归 0。直接写精确目标并完成。
  if (fromDb === toDb) {
    audio.volume = to;
    if (onDone) {
      onDone();
    }
    return;
  }

  const startedAt = performance.now();
  const duration = Math.max(1, ms);
  const step = Math.max(1, stepMs);

  _rampTimer = setInterval(() => {
    const ratio = Math.min(1, (performance.now() - startedAt) / duration);
    if (ratio >= 1) {
      // 末步直接写成精确目标值，不留 dB↔线性往返的尾差。
      audio.volume = to;
      clearInterval(_rampTimer);
      _rampTimer = 0;
      if (onDone) {
        onDone();
      }
      return;
    }
    audio.volume = clampVolume(volumeFromDb(fromDb + (toDb - fromDb) * ratio));
  }, step);
}

/**
 * 排下一次重试（指数退避到 RETRY_MAX_MS）。
 *
 * @returns {void}
 */
function scheduleRetry() {
  if (!_enabled || _unavailable || _retryTimer) {
    return;
  }

  const delay = _retryDelay;
  _retryTimer = setTimeout(() => {
    _retryTimer = 0;
    play();
  }, delay);
  _retryDelay = Math.min(_retryDelay * 2, RETRY_MAX_MS);
}

/**
 * 尝试开始播放；被自动播放策略拦下时进入静默退避重试。
 *
 * @returns {void}
 */
function play() {
  // 任何一次显式播放都取消旧的退避计时器；否则成功播放后还会多一次空 timer。
  clearTimeout(_retryTimer);
  _retryTimer = 0;

  if (!audio || !_enabled || _unavailable || !audio.paused) {
    return;
  }

  // 本次 play() 只是发起请求，尚未真正出声；成功回调里才置为 true。
  _started = false;

  // 开始播放前取消可能仍在进行的旧淡入/淡出：典型场景是页面加载时
  // setMusicEnabled(false) 起了一条 1→0 的 fade，用户在它结束前打开音乐。
  // 不清掉的话，旧 interval 会在 play() pending 期间继续改 volume。
  clearInterval(_rampTimer);
  _rampTimer = 0;

  // 从 0 起淡入：即使被策略拦下，音量也停在 0，下一次重试没有副作用。
  audio.volume = 0;

  const started = audio.play();
  if (!started || typeof started.then !== 'function') {
    // 旧实现没有返回 Promise：play() 返回即视为已开始，保持音量跟随可用。
    _started = true;
    rampTo(_volume, FADE_MS);
    return;
  }

  started.then(
    () => {
      // play() 可能在用户关闭音乐之后才 resolve：此时不能再淡入，否则会
      // 取消 setMusicEnabled(false) 正在进行的 fade-out，甚至跳过 pause。
      if (!_enabled || _unavailable || audio.paused) {
        return;
      }
      _started = true;
      _retryDelay = RETRY_MIN_MS;
      rampTo(_volume, FADE_MS);
    },
    () => {
      // 自动播放被策略拦截时，浏览器可能还没开始加载资源（preload="none"），
      // error 事件也就不会触发，缺文件会变成无限静默重试。若元素仍处于
      // “从未加载过”的空闲状态（readyState=HAVE_NOTHING=0、networkState=
      // NETWORK_IDLE=1、error=null），主动 load() 一次，让 404/解码失败暴露
      // 出来；若文件正常但仍被拦，load 在后台完成，重试阶梯照常等待用户手势。
      if (
        _enabled &&
        !_unavailable &&
        !audio.error &&
        audio.readyState === 0 &&
        audio.networkState === 1
      ) {
        audio.load();
      }
      // 被策略拦截：不打印、不弹窗，退避后重试。
      scheduleRetry();
    },
  );
}

/**
 * 立即重试一次（用户交互 / 窗口重新可见、聚焦时调用）。
 *
 * 交互是最可靠的一次机会，所以这里顺手清掉退避定时器并复位间隔——
 * 否则可能白等最多 30s 才出声。
 *
 * @returns {void}
 */
function resume() {
  if (!audio || !_enabled || _unavailable || !audio.paused) {
    return;
  }

  clearTimeout(_retryTimer);
  _retryTimer = 0;
  _retryDelay = RETRY_MIN_MS;
  play();
}

/* ————————————————————————————————————————————
 *  事件绑定
 * ———————————————————————————————————————————— */

if (audio) {
  // 文件缺失 / 解码失败：没有可播内容，停掉所有重试（否则每 30s 刷一条控制台）。
  audio.addEventListener('error', () => {
    if (_unavailable) {
      return;
    }
    _unavailable = true;
    _started = false;
    clearTimeout(_retryTimer);
    _retryTimer = 0;
    clearInterval(_rampTimer);
    _rampTimer = 0;
    audio.pause();

    const code = audio.error ? audio.error.code : 0;
    const src = audio.getAttribute('src') || 'music/bgm.flac';
    const reasons = [
      '未知错误',
      '加载被中止',
      '文件读取/网络错误',
      '音频解码失败（例如 32-bit float FLAC）',
      '文件不存在或格式不支持',
    ];
    const reason = reasons[code] || '未知错误';

    // 浏览器自己会先打一条 Failed to load resource: 404 / ERR_FILE_NOT_FOUND，
    // 那条改不掉也拦不住，所以这里紧接着把"该怎么做"讲清楚，让它不至于像报错。
    console.info(
      [
        `[audio] 音频加载失败（MediaError ${code}：${reason}）：${src}`,
        '        安静运行中，壁纸其它功能不受影响。',
        '        要加音乐：把 .flac 文件放进 music/ 并改名成 bgm.flac，然后在属性面板里把音乐开关关掉再打开一次（或重新加载壁纸）。',
        '        步骤见 music/README.md，或创意工坊页面上的说明。',
      ].join('\n'),
    );
  });

  // 任意一次用户交互都是重开播放的机会。
  for (const type of ['pointerdown', 'keydown', 'touchstart']) {
    document.addEventListener(type, resume, { passive: true });
  }

  window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      resume();
    }
  });
}

/* ————————————————————————————————————————————
 *  公开 API
 * ———————————————————————————————————————————— */

/**
 * 开关背景音乐：开启时淡入播放，关闭时先淡出再暂停。
 *
 * @param {boolean} enabled - 是否播放背景音乐。
 * @returns {void}
 */
export function setMusicEnabled(enabled) {
  _enabled = Boolean(enabled);
  if (!audio) {
    return;
  }

  if (_enabled) {
    _retryDelay = RETRY_MIN_MS;
    clearTimeout(_retryTimer);
    _retryTimer = 0;

    // 上次 error 后用户重新打开：无论此刻 paused 是什么状态，都先给文件
    // 一次重新加载的机会，再决定 play 还是把淡出中的音量拉回去。
    if (_unavailable) {
      _unavailable = false;
      audio.load(); // 重置媒体管线，重新走一遍加载
    }

    if (audio.paused) {
      // 上一次可能因为文件不存在失败过。用户重新打开开关时给文件一次机会：
      // 也许他刚把 bgm.flac 放进去，不必为此重启整个壁纸。
      play();
    } else if (_started) {
      // 已经出声（例如关闭后又迅速打开）：把淡出中被打断的音量拉回去。
      // 若 `paused === false` 但 `_started` 仍为 false，说明 play() 还在
      // 加载中：不要提前起音量斜坡，等成功回调按完整淡入处理。
      rampTo(_volume, FADE_MS);
    }
    return;
  }

  clearTimeout(_retryTimer);
  _retryTimer = 0;
  // 先淡出再暂停，直接 pause 会听出一个断口；回调里再查一次 _enabled，
  // 以免淡出期间用户又打开了音乐却被这里补上一记 pause。
  rampTo(0, FADE_MS, () => {
    if (!_enabled) {
      _started = false;
      audio.pause();
    }
  });
}

/**
 * 设置音量。
 *
 * 播放中即时跟随（VOLUME_MS 的短斜坡）；暂停中或 play() 尚在加载、还没有
 * 真正出声时只记录，下次淡入时使用。
 *
 * 这里**不能**用 FADE_MS：属性面板的滑块拖动时会连续发来一串值，每个值都排
 * 一条 1.2s 的斜坡，声音会永远落后滑块一截，松手后还要再追 1 秒多才到位。
 *
 * @param {number} level - 音量 0–100（Wallpaper Engine slider 值）。
 * @returns {void}
 */
export function setVolume(level) {
  if (level == null) {
    return;
  }
  const n = Number(level);
  if (!Number.isFinite(n)) {
    return;
  }

  _volume = clampVolume(n / 100);

  if (audio && _enabled && _started && !audio.paused) {
    rampTo(_volume, VOLUME_MS, undefined, VOLUME_STEP_MS);
  }
}

/**
 * 启动背景音乐（幂等）。
 *
 * @returns {void}
 */
export function start() {
  if (!audio) {
    return;
  }

  audio.loop = true;
  play();
}
