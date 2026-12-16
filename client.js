/**
 * dsh-opencode-cache-router — Client half.
 *
 * All visuals are inline style objects on theme tokens: no injected <style>,
 * no class names, so nothing can be dropped by a sanitizer or a stylesheet race.
 * The whole render is wrapped in a guarded function: if anything throws, the
 * section shows one readable line instead of blanking the Settings panel.
 */

window.__ModuleLoader__.load({
  id: 'dsh-opencode-cache-router',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'opencode-cache-router'
    const STATUS_PATH = '/opencode-cache-router/status'
    const REFRESH_MS = 5000

    // theme tokens
    const T = {
      text: 'var(--dsw-alias-label-primary)',
      muted: 'var(--dsw-alias-label-secondary)',
      border: 'var(--dsw-alias-border-l1)',
      border2: 'var(--dsw-alias-border-l2)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      base: 'var(--dsw-alias-bg-base)',
      brand: 'var(--dsw-alias-brand-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
    }

    const S = {
      root: {
        minHeight: '360px',
        maxWidth: '920px',
        margin: '0 auto',
        padding: '20px 24px 36px',
        boxSizing: 'border-box',
        color: T.text,
        fontSize: '13px',
        lineHeight: 1.5,
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
      },
      head: { display: 'flex', alignItems: 'flex-start', gap: '12px' },
      title: { fontSize: '20px', fontWeight: 600, margin: 0, letterSpacing: '-0.015em' },
      sub: { color: T.muted, fontSize: '12.5px', marginTop: '3px' },
      pills: { display: 'flex', gap: '6px', flexWrap: 'nowrap', flex: '0 0 auto', justifyContent: 'flex-end' },
      pill: {
        display: 'inline-flex', alignItems: 'center', gap: '6px', height: '24px', padding: '0 10px',
        borderRadius: '999px', border: `1px solid ${T.border}`, background: T.layer1,
        color: T.muted, fontSize: '12px', whiteSpace: 'nowrap',
      },
      dot: { width: '6px', height: '6px', borderRadius: '50%', background: T.ok, flex: 'none', display: 'inline-block' },
      card: {
        background: T.layer1, border: `1px solid ${T.border}`, borderRadius: '14px',
        padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px',
      },
      tabs: {
        display: 'flex', gap: '2px', padding: '3px', borderRadius: '10px', width: '100%',
        boxSizing: 'border-box', background: T.layer2, border: `1px solid ${T.border}`,
      },
      tab: {
        flex: '1 1 0', minWidth: 0, height: '30px', padding: '0 8px', borderRadius: '8px', border: '0',
        background: 'transparent', color: T.muted, fontSize: '12.5px', fontFamily: 'inherit',
        cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'center',
      },
      tabActive: {
        flex: '1 1 0', minWidth: 0, height: '30px', padding: '0 8px', borderRadius: '8px', border: '0',
        // Same treatment as the switch segments: solid brand fill, inverted text.
        background: T.brand, color: T.base, fontSize: '12.5px', fontWeight: 600, fontFamily: 'inherit',
        cursor: 'pointer', whiteSpace: 'nowrap', textAlign: 'center',
      },
      kpiRow: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' },
      kpi: { padding: '14px 16px', borderRadius: '14px', background: T.layer2, border: `1px solid ${T.border}`, minWidth: 0 },
      kpiLabel: { fontSize: '11.5px', color: T.muted, marginBottom: '6px' },
      kpiValue: { fontSize: '22px', fontWeight: 600, lineHeight: 1.15, letterSpacing: '-0.01em' },
      kpiHint: { fontSize: '11px', color: T.muted, marginTop: '4px' },
      cardHead: { display: 'flex', alignItems: 'center', gap: '10px', minHeight: '22px' },
      cardTitle: { fontSize: '14px', fontWeight: 600 },
      cardSub: { fontSize: '12px', color: T.muted },
      actions: { marginLeft: 'auto', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' },
      btn: {
        height: '28px', padding: '0 11px', borderRadius: '7px', border: `1px solid ${T.border2}`,
        background: 'transparent', color: T.text, fontSize: '12px', fontFamily: 'inherit',
        cursor: 'pointer', whiteSpace: 'nowrap',
      },
      btnPrimary: {
        height: '28px', padding: '0 11px', borderRadius: '7px', border: '1px solid transparent',
        background: T.brand, color: '#fff', fontSize: '12px', fontFamily: 'inherit',
        cursor: 'pointer', whiteSpace: 'nowrap',
      },
      btnGhost: {
        height: '28px', padding: '0 8px', borderRadius: '7px', border: '1px solid transparent',
        background: 'transparent', color: T.muted, fontSize: '12px', fontFamily: 'inherit', cursor: 'pointer',
      },
      grid2: { display: 'grid', gap: '10px 14px', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
      field: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 },
      label: { fontSize: '11px', color: T.muted },
      hint: { fontSize: '11px', color: T.muted, opacity: 0.85 },
      input: {
        height: '28px', padding: '0 8px', borderRadius: '7px', border: `1px solid ${T.border2}`,
        background: T.base, color: T.text, fontSize: '12px', fontFamily: 'inherit',
        width: '100%', boxSizing: 'border-box',
      },
      switchRow: { display: 'flex', alignItems: 'center', gap: '8px', height: '28px' },
      switchTrack: {
        position: 'relative', display: 'inline-flex', width: '36px', height: '20px',
        borderRadius: '999px', background: T.layer2, border: `1px solid ${T.border2}`,
        boxSizing: 'border-box', transition: 'background .15s, border-color .15s', flex: 'none',
      },
      switchInput: { position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, cursor: 'pointer' },
      switchKnob: {
        position: 'absolute', top: '2px', left: '2px', width: '14px', height: '14px',
        borderRadius: '50%', background: T.muted, boxShadow: '0 1px 2px rgba(0,0,0,.25)',
        transition: 'transform .15s, background .15s',
      },
      account: {
        border: `1px solid ${T.border}`, borderRadius: '12px', padding: '12px 14px',
        display: 'flex', flexDirection: 'column', gap: '10px', background: 'transparent',
      },
      accountTop: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      avatar: {
        width: '28px', height: '28px', borderRadius: '8px', background: T.layer2,
        border: `1px solid ${T.border}`, display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: '12px', fontWeight: 600, flex: 'none',
      },
      accountName: { fontSize: '13px', fontWeight: 600 },
      accountMeta: { fontSize: '11px', color: T.muted },
      quotas: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px 18px' },
      qTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '11px', color: T.muted, marginBottom: '4px' },
      track: { height: '6px', borderRadius: '999px', background: T.layer2, border: `1px solid ${T.border}`, overflow: 'hidden', boxSizing: 'border-box' },
      fill: { height: '100%', borderRadius: '999px', background: T.brand },
      stats: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(108px, 1fr))', gap: '10px' },
      stat: { padding: '10px 12px', borderRadius: '10px', background: T.layer2, border: `1px solid ${T.border}`, minWidth: 0 },
      statValue: { display: 'block', fontSize: '22px', fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.2 },
      statLabel: { display: 'block', fontSize: '11px', color: T.muted, marginTop: '1px' },
      th: {
        textAlign: 'left', padding: '8px', fontSize: '11px', fontWeight: 500, color: T.muted,
        borderBottom: `1px solid ${T.border}`, whiteSpace: 'nowrap', background: T.layer1,
        position: 'sticky', top: 0,
      },
      td: {
        padding: '8px', borderBottom: `1px solid ${T.border}`, whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums', verticalAlign: 'middle',
      },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '11.5px' },
      tableWrap: { overflow: 'auto', maxHeight: '320px', border: `1px solid ${T.border}`, borderRadius: '8px' },
      table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '12px' },
      seg: { display: 'inline-flex', padding: '2px', gap: '2px', background: T.layer2, border: `1px solid ${T.border}`, borderRadius: '8px' },
      segOn: {
        height: '22px', padding: '0 10px', border: 0, borderRadius: '6px',
        // Solid brand fill with inverted text: the selected side is obvious in
        // both themes without inventing a colour outside the token set.
        background: T.brand, color: T.base, fontSize: '12px', fontWeight: 600,
        fontFamily: 'inherit', cursor: 'pointer', boxShadow: '0 1px 2px rgba(0,0,0,.18)',
      },
      segOff: {
        height: '22px', padding: '0 10px', border: 0, borderRadius: '6px',
        background: 'transparent', color: T.muted, fontSize: '12px', fontWeight: 500,
        fontFamily: 'inherit', cursor: 'pointer',
      },
      bannerWarn: {
        padding: '10px 12px', borderRadius: '10px', fontSize: '12px',
        border: `1px solid ${T.warn}`, color: T.warn,
      },
      bannerErr: {
        padding: '10px 12px', borderRadius: '10px', fontSize: '12px',
        border: `1px solid ${T.error}`, color: T.error,
      },
      empty: {
        display: 'flex', flexDirection: 'column', gap: '6px', padding: '14px',
        border: `1px dashed ${T.border2}`, borderRadius: '10px', color: T.muted, fontSize: '12px',
      },
      details: { borderTop: `1px solid ${T.border}`, paddingTop: '10px', marginTop: '2px' },
      summary: { fontSize: '12px', fontWeight: 600, cursor: 'pointer', color: T.muted },
      foot: { display: 'flex', flexWrap: 'wrap', gap: '12px', color: T.muted, fontSize: '11px', paddingTop: '2px' },
      row: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      tag: {
        display: 'inline-flex', alignItems: 'center', height: '18px', padding: '0 7px',
        borderRadius: '999px', fontSize: '10.5px', border: `1px solid ${T.border2}`, color: T.muted,
      },
    }

    const DICT = {
      en: {
        nav: 'OpenCode routing', title: 'OpenCode routing',
        subtitle: 'Picks the account, keeps the cache warm, and retries on failure.',
        mode: 'Mode', modeEnabled: 'Routing on', modeObserve: 'Observe only', modeDryRun: 'Dry run',
        modeLabel: 'Take over the header',
        modeHintShort: 'On: really rewrites the header. Off: observe only. Dry run stays in Configuration.',
        modeOptEnabled: 'Take over (on)',
        modeOptObserve: 'Observe only (no write)',
        modeOptDryRun: 'Dry run (decide, no write)',
        modelVisibility: 'Visible models',
        modelHint: 'Checked models show up in the model picker; unchecked ones are hidden from it.',
        modelSearch: 'Filter by id or name…',
        modelAll: 'All',
        modelNone: 'None',
        modelApply: 'Apply visibility', applying: 'Applying…', applied: 'Applied',
        recentRequests: 'Recent requests', cost: 'Cost', time: 'When',
        tabOverview: 'Overview', tabAccounts: 'Accounts', tabQuota: 'Quota', tabModels: 'Models', tabConfig: 'Settings',
        kpiRequests: 'Requests', kpiHit: 'Cache hit', kpiCost: 'Measured cost', kpiCurrent: 'Active account', decisionsTitle: 'Routing decisions',
        trendTitle: 'Account usage trend', projectionTitle: 'Projected exhaustion', trendEmpty: 'Needs two usage refreshes to draw a trend.',
        ratePerHour: 'Rate (%/h)', etaLabel: 'Projected', lastsUntilReset: 'lasts until reset', window: 'Window', notRising: 'flat',
        usedSuffix: 'used', renewsOn: 'renews', paceHit: 'On pace to hit the limit', averaging: 'Averaging', perDay: 'a day',
        officialTrendTitle: 'Official usage trend', perDayLabel: 'per day', monthToDate: 'this month', monthProjected: 'projected month end', daysLeft: 'days left',
        alertCrit: 'Quota critical', alertWarn: 'Quota high', alertSoon: 'likely to hit the limit soon',
        fallbackOrder: 'Fallback order', moveUp: 'Move up', moveDown: 'Move down',
        keyReadyShort: 'Key stored', keyMissingShort: 'No key', keyUnknown: 'Checking…',
        unsaved: 'unsaved', newAccountHint: 'Save the account to fetch its quota.',
        refreshNow: 'Refresh now', catalogUpdated: 'catalog updated', useThisAccount: 'Use', switchTo: 'Switch',
        unsavedChanges: 'Unsaved changes — press Save to apply.', usageFailed: 'Quota read failed',
        updateAvailable: 'New version', updateView: 'View release', updateCopy: 'Copy install command', updateCopied: 'Copied', updateLater: 'Later',
        errInvalidKey: 'API key is invalid or revoked', errNotSubscribed: 'This account has no OpenCode Go subscription',
        errAuth: 'Authentication failed', errQuota: 'Quota exhausted', errRateLimit: 'Rate limited',
        legendUsage: 'Usage', legendForecast: 'Forecast', legendLimit: 'Limit', noRenewal: 'no renewal date',
        modelDrift: 'Picker vs catalog', missing: 'missing', extra: 'extra',
        syncModels: 'Sync list', driftNone: 'in sync',
        keyReady: 'Key stored — paste a new one to replace it.',
        keyMissing: 'No key yet — paste it and hit Save key.',
        keyStored: 'configured · paste to replace',
        rollingShort: '5h', weeklyShort: 'wk', monthlyShort: 'mo',
        zoneStatus: 'Status',
        zoneConfig: 'Settings',
        enabledLabel: 'Enabled', disabledChip: 'disabled', preferPrimary: 'Return to primary account',
        preferPrimaryHint: 'Off by default: once traffic moved to a backup account it stays there, keeping its cache warm.',
        duplicateWarning: 'The profile patch declares more than one llm-pi-ai row; the last one wins. Remove the duplicates.',
        modelPickerNote: 'The picker refreshes on its next open.',
        modelEmpty: 'Catalog not loaded yet.',
        newModels: 'New models found',
        addNewModels: 'Add to visible models',
        restartNotice: 'Declared the llm-pi-ai row in your profile patch. Restart DSH once; after that these checkboxes apply immediately.',
        accounts: 'Accounts', account: 'Account', plan: 'Plan',
        rolling: '5h', weekly: 'Week', monthly: 'Month',
        state: 'State', switch: 'Use', remove: 'Remove', current: 'active', autoLabel: 'auto', autoSwitch: 'Auto switch',
        ready: 'ready', exhausted: 'spent', 'auth-blocked': 'blocked', throttled: 'throttled', 'no-key': 'no key',
        refreshUsage: 'Refresh quota', refreshCatalog: 'Refresh catalog', addAccount: 'Add account',
        checkedAgo: 'checked',
        saveKey: 'Save key', keyHint: 'Stored in the DSH credential service; never shown again.', overview: 'Overview', requests: 'Decisions', rotations: 'Rotations', creates: 'New routes', keeps: 'Reused',
        keyRefLabel: 'Credential ref', apiKeyLabel: 'API key',
        conflicts: 'Coexisting plugins', conflictWarn: 'Another OpenCode plugin is installed. Routing stays observe-only until it is removed or coexistence is allowed.',
        wiringFailed: 'Host hooks did not all register, so routing is not active. Check the DSH log for "opencode-cache-router".',
        sessions: 'Sessions', noTraffic: 'No OpenCode Go request has reached this plugin yet.',
        noTrafficHint: 'It only touches the routes listed below. Once a request arrives, sessions, cache hit ratios and rotation history appear here.',
        trafficHint: 'A new routing id is issued only after two cold turns; the next request reuses it.',
        session: 'Session', route: 'Routing id', hit: 'Cache hit', ttft: 'First token', tps: 'Tokens/s',
        rotationsCol: 'Rotations', trend: 'Recent hit ratio', lastDecision: 'Last decision',
        usage: 'Measured usage', tokens: 'tokens', cost: 'estimated cost', calls: 'calls',
        catalog: 'Model catalog', catalogLine: 'models known',
        none: '—', never: 'never', reasonLabel: 'Inactive reasons',
        error: 'Status endpoint unavailable', stale: 'Connection lost; showing the last snapshot.',
        loading: 'Loading…', uptime: 'uptime',
        report: 'Official usage', reportRequests: 'requests', reportTokens: 'tokens', reportCost: 'cost',
        reportNote: 'console export', reportEmpty: 'no settled usage in this range yet',
        configTitle: 'Configuration', groupAccounts: 'Accounts and keys', groupFailover: 'Failover and quota',
        groupRouting: 'Cache routing', activeAccountLabel: 'Active account',
        softLimitPct: 'Prefer switch at (%)', exhaustedPct: 'Exhausted at (%)',
        usageRefreshMs: 'Quota refresh (s)', authCooldownMs: 'Auth block (min)', modelQuarantineMs: 'Model quarantine (min)',
        maxStreamAttempts: 'Max attempts', fallbackProvider: 'Fallback provider', fallbackModel: 'Fallback model',
        fallbackNone: '— none —', fallbackUnlisted: 'not in the current directory',
        fallbackOnCapacity: 'Fall back when spent',
        warmThresholdPct: 'Warm threshold (%)', minRotationGapMs: 'Rotation gap (s)', cacheTtlMs: 'Idle TTL (min)',
        speedGate: 'Speed gate', slowTtftMs: 'Slow first token (ms)', slowTps: 'Slow throughput (t/s)',
        slowStreak: 'Slow turns to rotate', prefixTracking: 'Rewritten prompt = cold', poolEnabled: 'Warm route pool',
        poolMinHitPct: 'Pool min hit (%)', allowCoexistence: 'Allow coexistence',
        foreignHeader: 'Foreign header', debug: 'Debug logging',
        saveConfig: 'Save', resetConfig: 'Discard', configSaved: 'Saved and applied live.', advanced: 'Advanced',
        renderFailed: 'This panel failed to render',
      },
      zh: {
        nav: 'OpenCode 路由', title: 'OpenCode 路由',
        subtitle: '自动选号、缓存保温，出错自动换号重试。',
        mode: '模式', modeEnabled: '路由生效', modeObserve: '仅观测', modeDryRun: '演练',
        modeLabel: '接管请求头',
        modeHintShort: '开：真正接管请求头；关：只看不改。演练仍在下方配置里选。',
        modeOptEnabled: '接管（生效）',
        modeOptObserve: '仅观测（不改写）',
        modeOptDryRun: '演练（算但不写）',
        modelVisibility: '模型可见性',
        modelHint: '勾选的模型会出现在模型选择器里，取消勾选即从选择器里隐藏。',
        modelSearch: '按 id 或名称筛选…',
        modelAll: '全选',
        modelNone: '全不选',
        modelApply: '应用可见性', applying: '应用中…', applied: '已生效',
        recentRequests: '最近请求', cost: '费用', time: '时间',
        tabOverview: '概览', tabAccounts: '账号', tabQuota: '额度', tabModels: '模型', tabConfig: '设置',
        kpiRequests: '请求数', kpiHit: '缓存命中', kpiCost: '实测花费', kpiCurrent: '当前账号', decisionsTitle: '路由决策',
        trendTitle: '账号使用趋势', projectionTitle: '预计额度耗尽', trendEmpty: '需要至少两次额度刷新才能画出趋势。',
        ratePerHour: '速率（%/小时）', etaLabel: '预计', lastsUntilReset: '重置前不会耗尽', window: '窗口', notRising: '持平',
        usedSuffix: '已用', renewsOn: '重置', paceHit: '按当前速度触顶', averaging: '日均', perDay: '',
        officialTrendTitle: '官方用量趋势', perDayLabel: '日均', monthToDate: '本月已花', monthProjected: '预计月末', daysLeft: '剩余',
        alertCrit: '额度告警', alertWarn: '额度偏高', alertSoon: '预计很快触顶',
        fallbackOrder: '回退顺序', moveUp: '上移', moveDown: '下移',
        keyReadyShort: '已配置密钥', keyMissingShort: '未配置密钥', keyUnknown: '检测中…',
        unsaved: '未保存', newAccountHint: '保存后会读取该账号的额度。',
        refreshNow: '立即刷新', catalogUpdated: '目录更新于', useThisAccount: '用此号', switchTo: '切到此号',
        unsavedChanges: '有未保存的修改，点「保存」后生效。', usageFailed: '额度读取失败',
        updateAvailable: '有新版本', updateView: '查看更新', updateCopy: '复制安装命令', updateCopied: '已复制', updateLater: '以后再说',
        errInvalidKey: '密钥无效或已被撤销', errNotSubscribed: '该账号未订阅 OpenCode Go',
        errAuth: '认证失败', errQuota: '额度耗尽', errRateLimit: '触发限流',
        legendUsage: '使用', legendForecast: '预测', legendLimit: '限额', noRenewal: '无重置时间',
        modelDrift: '选择器 vs 目录', missing: '缺少', extra: '多出',
        syncModels: '同步列表', driftNone: '一致',
        keyReady: '已配置密钥 · 输入新密钥可替换',
        keyMissing: '尚未配置密钥 · 粘贴后点保存密钥',
        keyStored: '已配置 · 输入新值可替换',
        rollingShort: '5h', weeklyShort: '周', monthlyShort: '月',
        zoneStatus: '运行状态',
        zoneConfig: '设置',
        enabledLabel: '启用', disabledChip: '已禁用', preferPrimary: '主号恢复后回位',
        preferPrimaryHint: '默认关闭：切到备用号后保持不动，避免换号导致缓存变冷。',
        duplicateWarning: 'profile 补丁里有多个 llm-pi-ai 行，以最后一个为准，建议删掉多余的。',
        modelPickerNote: '下次打开模型选择器时生效。',
        modelEmpty: '模型目录还没加载。',
        newModels: '发现新模型',
        addNewModels: '加入可见列表',
        restartNotice: '已在 profile 补丁里声明 llm-pi-ai 行：重启一次 DSH 后，这里的勾选即可即时生效。',
        accounts: '账号', account: '账号', plan: '套餐',
        rolling: '5 小时', weekly: '本周', monthly: '本月',
        state: '状态', switch: '切换', remove: '删除', current: '当前', autoLabel: '自动', autoSwitch: '自动切换',
        ready: '可用', exhausted: '额度耗尽', 'auth-blocked': '凭据失效', throttled: '被限流', 'no-key': '未配密钥',
        refreshUsage: '刷新额度', refreshCatalog: '刷新目录', addAccount: '添加账号',
        checkedAgo: '检查于',
        saveKey: '保存密钥', keyHint: '存入 DSH 凭据服务，之后不再显示。',
        overview: '概览', requests: '判定', rotations: '轮换', creates: '新建路由', keeps: '沿用',
        keyRefLabel: '凭据引用', apiKeyLabel: 'API 密钥',
        conflicts: '共存插件', conflictWarn: '检测到其它 OpenCode 插件；在卸载或允许共存前保持仅观测。',
        wiringFailed: '宿主钩子未全部注册，路由未生效。请查看 DSH 日志中的 "opencode-cache-router"。',
        sessions: '会话', noTraffic: '还没有 OpenCode Go 请求进入本插件。',
        noTrafficHint: '它只接管下面列出的路由；请求进来后会显示会话、命中率与轮换记录。',
        trafficHint: '连续两轮未命中才换路由 id，下一条请求复用新 id。',
        session: '会话', route: '路由 id', hit: '命中', ttft: '首字', tps: 'Tokens/秒',
        rotationsCol: '轮换', trend: '最近命中', lastDecision: '最近决策',
        usage: '本机实测用量', tokens: 'tokens', cost: '估算成本', calls: '次调用',
        catalog: '模型目录', catalogLine: '个模型',
        none: '—', never: '从未', reasonLabel: '未动作原因',
        error: '状态接口不可用', stale: '连接中断，显示最后一次快照。',
        loading: '加载中…', uptime: '已运行',
        report: '官方用量', reportRequests: '请求', reportTokens: 'tokens', reportCost: '费用',
        reportNote: '控制台导出', reportEmpty: '该区间尚无已结算用量',
        configTitle: '配置', groupAccounts: '账号与密钥', groupFailover: '容灾与配额',
        groupRouting: '缓存路由', activeAccountLabel: '当前账号',
        softLimitPct: '优先换号阈值（%）', exhaustedPct: '判定耗尽（%）',
        usageRefreshMs: '额度刷新（秒）', authCooldownMs: '凭据失效冷却（分）', modelQuarantineMs: '单模型隔离（分）',
        maxStreamAttempts: '最大尝试次数', fallbackProvider: '回退 provider', fallbackModel: '回退模型',
        fallbackNone: '— 不设置 —', fallbackUnlisted: '不在当前目录中',
        fallbackOnCapacity: '整池耗尽时回退',
        warmThresholdPct: '命中率阈值（%）', minRotationGapMs: '最小轮换间隔（秒）', cacheTtlMs: '空闲视为冷（分）',
        speedGate: '速度门控', slowTtftMs: '慢首字（毫秒）', slowTps: '慢吞吐（t/s）',
        slowStreak: '连续偏慢轮数', prefixTracking: '提示词改写视为冷', poolEnabled: '热路由池',
        poolMinHitPct: '入池最低命中（%）', allowCoexistence: '允许共存',
        foreignHeader: '外部头部', debug: '调试日志',
        saveConfig: '保存', resetConfig: '放弃修改', configSaved: '已保存并即时生效。', advanced: '高级',
        renderFailed: '面板渲染失败',
      },
    }

    const HINTS = {
      en: {
        accountName: 'Shown only in this console; it is not sent to the gateway.',
        accountPlan: 'Your subscription tier; display only.',
        accountRef: 'Credential slot name. The key itself lives in the DSH credential service.',
        accountKey: 'Paste a new key to store it; the saved key is never shown again.',
        active: 'Auto picks the healthiest, least-used account. A fixed choice keeps one account.',
        autoSwitch: 'Off: keep the current account even when another has more quota left.',
        soft: '100 = switch only when spent; lower = move early to a more idle account.',
        ex: 'At this percentage the account counts as out of quota and is skipped.',
        usage: 'How often the plugin re-reads the official quota.',
        auth: 'After a credential error, this account rests for this long.',
        quarantine: 'After failures on one model, skip only that model on that account.',
        attempts: 'How many accounts one request may try before giving up.',
        fbc: 'When every account is out of quota, hand the request to the fallback route.',
        fbp: 'Provider route used for that fallback, for example deepseek-account.',
        fbm: 'Model used for that fallback, for example deepseek-flash.',
        mode: 'Routing on rewrites the routing header; observe and dry run only record decisions.',
        warm: 'Hit ratio below this counts as cold. Two cold turns in a row rotate the id.',
        gap: 'Minimum time between two rotations, to avoid thrashing the cache.',
        ttl: 'A session idle longer than this is treated as cold on its next turn.',
        speed: 'Also rotate a cold route that stays slow; warm routes are never rotated for speed.',
        ttft: 'First token slower than this counts as slow.',
        tps: 'Output throughput below this counts as slow.',
        streak: 'How many slow turns in a row before the route is replaced.',
        prefix: 'A rewritten system prompt or a compacted history is cold anyway, so rotate for free.',
        pool: 'Reuse routing ids that were rotated away while still warm.',
        poolmin: 'Only ids measured at or above this hit ratio enter the pool.',
        coexist: 'Allow another OpenCode plugin to write the same header at the same time. Not recommended.',
        foreign: 'When a header written by someone else is present: keep it, or take it over.',
        debug: 'Write one line per decision to the DSH log.',
        preferPrimary: 'Auto mode returns to the primary account once it is under the soft limit again.',
      },
      zh: {
        accountName: '只在这个面板里显示，不会发给网关。',
        accountPlan: '你的订阅档位，仅用于展示。',
        accountRef: '凭据槽位名；密钥本身存在 DSH 凭据服务里。',
        accountKey: '粘贴新密钥即可保存；保存后不会再显示。',
        active: '自动会挑最健康、用得最少的号；指定后固定用某个号。',
        autoSwitch: '关闭后即使别的号额度更多，也不主动换号。',
        soft: '100 = 用完才换；低于 100 会提前换到更空闲的号。',
        ex: '到了这个百分比就算该号额度用尽，直接跳过。',
        usage: '多久重新读一次官方额度。',
        auth: '出现凭据错误后，这个号休息多久。',
        quarantine: '某个模型连续失败时，只在该号上跳过这个模型。',
        attempts: '一次请求最多尝试几个号再放弃。',
        fbc: '所有号额度都用尽时，把这条请求交给回退路由。',
        fbp: '回退用的 provider 路由；下拉里是当前 Harness 实际可用的路由。',
        fbm: '回退用的模型；选项按所选 provider 过滤。',
        mode: '路由生效会真的改写路由头；仅观测/演练只记录决策。',
        warm: '命中率低于它算“冷”，连续两轮冷才换路由 id。',
        gap: '两次换路由 id 的最小间隔，避免把缓存抖没。',
        ttl: '会话空闲超过这个时间，下一轮视为冷。',
        speed: '冷路由如果持续偏慢，也换一个后端；热路由绝不因速度被换。',
        ttft: '首字超过这个时间算“偏慢”。',
        tps: '输出速度低于这个值算“偏慢”。',
        streak: '连续几轮偏慢才更换路由。',
        prefix: '系统提示词被改写或历史被压缩时本来就冷，这时换 id 不额外付出代价。',
        pool: '复用那些被换下时仍然热的路由 id。',
        poolmin: '命中率不低于这个值才有资格进池。',
        coexist: '允许其它 OpenCode 插件同时写同一个头，不推荐。',
        foreign: '遇到别人写的路由头：保留它，还是覆盖它。',
        debug: '每次判定往 DSH 日志写一行。',
        preferPrimary: '自动模式下，主号额度回到阈值以下就切回主号。',
      },
    }

    const REASONS = {
      en: {
        'not-target': 'not an OpenCode route', 'aux-call': 'auxiliary call', 'no-session': 'no session id',
        observe: 'observe only', 'coexistence-guard': 'coexisting plugin', 'foreign-header': 'foreign header kept',
        bootstrap: 'new route', 'pool-adopt': 'adopted warm route', dedupe: 'retry deduped',
        cooldown: 'rotation gap', idle: 'session idle', warm: 'cache warm', settling: 'prefill settling',
        'prefix-change': 'prompt rewritten', 'slow-route': 'cold and slow', 'cache-miss': 'cache cold',
      },
      zh: {
        'not-target': '非 OpenCode 路由', 'aux-call': '辅助调用', 'no-session': '无会话 id',
        observe: '仅观测', 'coexistence-guard': '共存插件让位', 'foreign-header': '保留外部头部',
        bootstrap: '新建路由', 'pool-adopt': '复用热路由', dedupe: '重试去重',
        cooldown: '轮换间隔', idle: '会话空闲', warm: '缓存命中', settling: '预填等待',
        'prefix-change': '提示词已改写', 'slow-route': '冷且偏慢', 'cache-miss': '缓存未命中',
      },
    }

    function createStatusStore() {
      let snapshot = { data: null, error: null, loading: true, fetchedAt: null }
      const listeners = new Set()
      let timer = null
      function emit() {
        for (const listener of listeners) listener()
      }
      async function refresh() {
        try {
          const response = await fetch(STATUS_PATH, { cache: 'no-store' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          snapshot = { data: await response.json(), error: null, loading: false, fetchedAt: Date.now() }
        } catch (error) {
          snapshot = { ...snapshot, error: String(error?.message ?? error), loading: false }
        }
        emit()
      }
      async function act(body) {
        try {
          const response = await fetch(STATUS_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const payload = await response.json().catch(() => null)
          snapshot = {
            ...snapshot,
            error: null,
            actionError: null,
            notice: payload?.restartRequired === true ? 'restart' : null,
          }
        } catch (error) {
          snapshot = { ...snapshot, actionError: String(error?.message ?? error) }
        }
        await refresh()
      }
      return {
        subscribe(listener) {
          listeners.add(listener)
          if (timer === null) {
            void refresh()
            timer = setInterval(() => void refresh(), REFRESH_MS)
          }
          return () => {
            listeners.delete(listener)
            if (listeners.size === 0 && timer !== null) {
              clearInterval(timer)
              timer = null
            }
          }
        },
        getSnapshot() {
          return snapshot
        },
        refresh,
        act,
      }
    }

    const statusStore = createStatusStore()

    function makeT(ctx) {
      const translate = ctx.locale.bind(NS)
      return (key) => {
        try {
          const value = translate(key)
          if (typeof value === 'string' && value !== key) return value
        } catch {
          // Fall through.
        }
        return DICT.en[key] ?? DICT.zh?.[key] ?? key
      }
    }

    function activeLocaleId(ctx) {
      try {
        return String(ctx.locale.getSnapshot()?.active ?? 'en').toLowerCase()
      } catch {
        return 'en'
      }
    }

    function reasonText(ctx, reason) {
      if (!reason) return '—'
      const locale = activeLocaleId(ctx)
      const dict = REASONS[locale] ?? REASONS.en
      return dict[reason] ?? REASONS.en[reason] ?? reason
    }

    function useLocaleRevision(ctx) {
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        let dispose
        try {
          dispose = ctx.locale.subscribe(() => bump((value) => value + 1))
        } catch {
          dispose = undefined
        }
        return dispose
      }, [])
    }

    function useStatus() {
      return React.useSyncExternalStore(statusStore.subscribe, statusStore.getSnapshot)
    }

    const fmt = {
      pct(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
        if (value === 0) return '0%'
        return `${value.toFixed(value >= 10 ? 0 : 1)}%`
      },
      ms(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
        return value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${Math.round(value)}ms`
      },
      int(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
        try {
          return value.toLocaleString()
        } catch {
          return String(value)
        }
      },
      tps(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
        return value.toFixed(0)
      },
      countdown(target, from = Date.now()) {
        // The usage API reports ISO strings; accept both shapes.
        const at = typeof target === 'number' ? target : Date.parse(String(target ?? ''))
        if (!Number.isFinite(at)) return ''
        const ms = at - from
        if (ms <= 0) return ''
        const minutes = Math.floor(ms / 60000)
        const hours = Math.floor(minutes / 60)
        const days = Math.floor(hours / 24)
        if (days > 0) return `${days}d ${hours % 24}h`
        if (hours > 0) return `${hours}h ${minutes % 60}m`
        return `${Math.max(1, minutes)}m`
      },
      usd(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
        if (value === 0) return '$0'
        return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`
      },
      ago(from, now) {
        if (typeof from !== 'number' || !Number.isFinite(from)) return '—'
        const seconds = Math.max(0, Math.round((now - from) / 1000))
        if (seconds < 60) return `${seconds}s`
        const minutes = Math.round(seconds / 60)
        if (minutes < 60) return `${minutes}m`
        const hours = Math.round(minutes / 60)
        return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`
      },
      route(routeId) {
        if (typeof routeId !== 'string' || routeId === '') return '—'
        return routeId.length > 14 ? `${routeId.slice(0, 10)}…${routeId.slice(-3)}` : routeId
      },
    }

    function toneColor(tone) {
      if (tone === 'warn') return T.warn
      if (tone === 'err') return T.error
      if (tone === 'ok') return T.ok
      return T.muted
    }

    function toneOfPct(pct) {
      if (typeof pct !== 'number' || !Number.isFinite(pct)) return ''
      if (pct >= 95) return 'err'
      if (pct >= 80) return 'warn'
      return ''
    }

    /**
     * One stable colour per quota window, so the three bars read apart at a
     * glance instead of three identical tracks.
     *
     * These are literal hues on purpose: the theme's only accent token is
     * `brand-primary`, which this skin resolves to near-black, so it cannot
     * distinguish anything. The three hues are mid-tone and legible on both the
     * light and the dark surface, and deliberately avoid amber and red so those
     * two stay reserved for the "running out" signal below.
     */
    const QUOTA_PALETTE = {
      rolling: '#3b82f6',
      weekly: '#10b981',
      monthly: '#8b5cf6',
    }

    /**
     * The window's own hue, overridden by severity: >= 90% warns and >= 100%
     * errors, whatever window it is.
     */
    function quotaColor(kind, pct) {
      const tone = toneOfPct(pct)
      if (tone !== '') return toneColor(tone)
      return QUOTA_PALETTE[kind] ?? T.muted
    }

    // ── primitives ────────────────────────────────────────────────────────
    function Card({ key, title, sub, actions, children, surface }) {
      const head = (title || actions)
        ? h('div', { key: 'head', style: S.cardHead }, [
          title ? h('span', { key: 'title', style: S.cardTitle }, title) : null,
          sub ? h('span', { key: 'sub', style: S.cardSub }, sub) : null,
          actions ? h('div', { key: 'actions', style: S.actions }, actions) : null,
        ])
        : null
      return h('section', {
        key,
        style: surface === 'tint' ? { ...S.card, background: T.layer2 } : S.card,
      }, [head, h('div', { key: 'body' }, children)])
    }

    function ZoneTitle({ key, title, hint }) {
      return h('div', {
        key,
        style: {
          display: 'flex', alignItems: 'baseline', gap: '10px',
          margin: '14px 0 -2px', paddingTop: '6px', borderTop: `1px solid ${T.border}`,
        },
      }, [
        h('span', {
          key: 't',
          style: { fontSize: '12px', fontWeight: 600, letterSpacing: '0.04em', color: T.muted, textTransform: 'uppercase' },
        }, title),
        hint ? h('span', { key: 'h', style: S.hint }, hint) : null,
      ])
    }

    function Btn({ key, label, onClick, variant, disabled }) {
      const style = variant === 'primary' ? S.btnPrimary : variant === 'ghost' ? S.btnGhost : S.btn
      return h('button', {
        key,
        type: 'button',
        style: { ...(disabled === true ? { ...style, opacity: 0.4, cursor: 'default' } : style), transition: 'filter .12s' },
        disabled: disabled === true,
        onMouseEnter: (event) => {
          if (disabled !== true) event.currentTarget.style.filter = 'brightness(1.12)'
        },
        onMouseLeave: (event) => {
          event.currentTarget.style.filter = ''
        },
        onMouseDown: (event) => {
          if (disabled !== true) event.currentTarget.style.filter = 'brightness(0.94)'
        },
        onMouseUp: (event) => {
          if (disabled !== true) event.currentTarget.style.filter = 'brightness(1.12)'
        },
        onClick,
      }, label)
    }

    let hintFor = null
    const INLINE_KEYS = new Set(['fbc', 'speed', 'pre', 'pool', 'co', 'dbg', 'preferPrimary'])
    let switchLabels = { on: 'on', off: 'off' }

    const FIELD_ALIASES = {
      label: 'accountName',
      plan: 'accountPlan',
      ref: 'accountRef',
      secret: 'accountKey',
      q: 'quarantine',
      att: 'attempts',
      st: 'ttft',
      sps: 'tps',
      ss: 'streak',
      pre: 'prefix',
      pmin: 'poolmin',
      co: 'coexist',
      fh: 'foreign',
      dbg: 'debug',
      soft: 'soft',
      ex: 'ex',
      usage: 'usage',
      auth: 'auth',
      fbc: 'fbc',
      fbp: 'fbp',
      fbm: 'fbm',
      mode: 'mode',
      warm: 'warm',
      gap: 'gap',
      ttl: 'ttl',
      speed: 'speed',
      pool: 'pool',
      active: 'active',
    }

    function Field(props, child) {
      const { key, label, hint, children } = props ?? {}
      const control = children ?? child
      const description = hint ?? (typeof hintFor === 'function' ? hintFor(key) : '')
      // Toggles read as a setting row: label on the left, switch on the right,
      // explanation underneath. Inputs keep the label-above layout.
      if (INLINE_KEYS.has(key)) {
        return h('div', { key, style: { padding: '6px 0', minWidth: 0 } }, [
          h('div', { key: 'row', style: { display: 'flex', alignItems: 'center', gap: '10px' } }, [
            h('span', { key: 'l', style: { ...S.label, fontSize: '12px', color: T.text, flex: '1 1 auto' } }, label),
            h('span', { key: 'c', style: { flex: 'none' } }, control),
          ]),
          description ? h('span', { key: 'h', style: S.hint }, description) : null,
        ])
      }
      return h('div', { key, style: S.field }, [
        h('span', { key: 'l', style: S.label }, label),
        h('span', { key: 'c', style: { display: 'block' } }, control),
        description ? h('span', { key: 'h', style: S.hint }, description) : null,
      ])
    }

    function TextInput({ value, onChange, placeholder, type }) {
      return h('input', {
        style: S.input,
        type: type ?? 'text',
        value: typeof value === 'string' ? value : '',
        placeholder,
        autoComplete: 'off',
        onChange: (event) => onChange(event.target.value),
      })
    }

    function NumInput({ value, onChange, min, max, step }) {
      return h('input', {
        style: S.input,
        type: 'number',
        value: typeof value === 'number' || typeof value === 'string' ? value : '',
        min, max, step,
        onChange: (event) => onChange(Number(event.target.value)),
      })
    }

    function Select({ value, options, onChange }) {
      return h('select', {
        style: S.input,
        value: typeof value === 'string' ? value : '',
        onChange: (event) => onChange(event.target.value),
      }, options.map((option) => h('option', { key: option.value, value: option.value }, option.label)))
    }

    function Switch({ checked, onChange, label }) {
      const on = checked === true
      const options = [
        { value: false, label: switchLabels.off },
        { value: true, label: switchLabels.on },
      ]
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, [
        h('span', { key: 'seg', style: S.seg }, options.map((option) => h('button', {
          key: String(option.value),
          type: 'button',
          style: option.value === on ? { ...S.segOn, minWidth: '32px' } : { ...S.segOff, minWidth: '32px' },
          onClick: () => onChange(option.value),
        }, option.label))),
        label ? h('span', { key: 'tx', style: { fontSize: '12px', color: T.muted } }, label) : null,
      ])
    }

    function Seg({ key, value, options, onChange }) {
      return h('div', { key, style: S.seg }, options.map((option) => h('button', {
        key: option.value,
        type: 'button',
        style: option.value === value ? S.segOn : S.segOff,
        onClick: () => onChange(option.value),
      }, option.label)))
    }

    function Stat({ key, label, value }) {
      return h('div', { key, style: S.stat }, [
        h('b', { key: 'v', style: S.statValue }, value),
        h('span', { key: 'l', style: S.statLabel }, label),
      ])
    }

    function QuotaBar({ key, label, pct, kind, resetsAt }) {
      const color = quotaColor(kind, pct)
      const width = typeof pct === 'number' && Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0
      const reset = fmt.countdown(resetsAt)
      return h('div', { key }, [
        h('div', { key: 'top', style: { ...S.qTop, justifyContent: 'flex-start', gap: '8px' } }, [
          h('span', { key: 'l', style: { flex: '1 1 auto' } }, [
            label,
            reset === '' ? null : h('span', { key: 'c', style: { ...S.hint, marginLeft: '6px', fontVariantNumeric: 'tabular-nums' } }, reset),
          ]),
          h('span', { key: 'v', style: { color, fontVariantNumeric: 'tabular-nums' } }, fmt.pct(pct)),
        ]),
        h('div', { key: 'track', style: S.track }, h('div', {
          key: 'fill',
          style: { ...S.fill, width: `${width}%`, background: color },
        })),
      ])
    }

    function Kpi({ key, label, value, hint }) {
      return h('div', { key, style: S.kpi }, [
        h('div', { key: 'l', style: S.kpiLabel }, label),
        h('div', { key: 'v', style: S.kpiValue }, value),
        hint ? h('div', { key: 'h', style: S.kpiHint }, hint) : null,
      ])
    }

    function TrendChart({ accountLabel, windowLabel, history, windowKey, now, resetsAt, projection, currentPct, t }) {
      const points = (Array.isArray(history) ? history : []).filter((point) => point && typeof point[windowKey] === 'number')
      if (points.length < 2) return h('div', { style: S.empty }, t('trendEmpty'))
      const last = points[points.length - 1]
      const pct = typeof currentPct === 'number' ? currentPct : last[windowKey]
      const color = quotaColor(windowKey, pct)
      const rate = projection && typeof projection.ratePerHour === 'number' ? projection.ratePerHour : null
      const resetTs = Number.isFinite(resetsAt) ? resetsAt : null
      const endTs = resetTs !== null ? resetTs : now + 7 * 24 * 3_600_000
      const projectedEnd = rate !== null && rate > 0 ? pct + rate * ((endTs - last.at) / 3_600_000) : null
      const yMax = Math.max(120, Math.ceil(Math.max(pct, projectedEnd ?? pct, 100) / 50) * 50)
      const x0 = points[0].at
      const x1 = Math.max(endTs, last.at + 30 * 60_000)
      const width = 640
      const height = 210
      const padL = 34
      const padR = 46
      const padT = 12
      const padB = 26
      const xAt = (at) => padL + ((at - x0) / (x1 - x0)) * (width - padL - padR)
      const yPct = (value) => padT + (1 - Math.min(yMax, Math.max(0, value)) / yMax) * (height - padT - padB)
      const usageLine = points.map((point) => xAt(point.at).toFixed(1) + ',' + yPct(point[point[windowKey]] ?? point[windowKey]).toFixed(1)).join(' ')
      const bottom = yPct(0)
      const areaPath = 'M ' + xAt(points[0].at).toFixed(1) + ' ' + yPct(points[0][windowKey]).toFixed(1) + ' L '
        + points.slice(1).map((point) => xAt(point.at).toFixed(1) + ' ' + yPct(point[windowKey]).toFixed(1)).join(' L ')
        + ' L ' + xAt(last.at).toFixed(1) + ' ' + bottom.toFixed(1) + ' L ' + xAt(points[0].at).toFixed(1) + ' ' + bottom.toFixed(1) + ' Z'
      const yTicks = [0, 50, 100, 150].filter((value) => value <= yMax)
      const xTicks = [0, 1 / 3, 2 / 3, 1].map((ratio) => x0 + (x1 - x0) * ratio)
      const formatDate = (ts) => {
        try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) } catch { return '' }
      }
      const resetText = resetTs !== null ? t('renewsOn') + ' ' + formatDate(resetTs) : t('noRenewal')
      const paceText = rate !== null && rate > 0
        ? (projectedEnd !== null && projectedEnd > 100 ? t('paceHit') + ' ' + formatDate(last.at + ((100 - pct) / rate) * 3_600_000) : t('lastsUntilReset'))
        : t('notRising')
      const averaging = rate !== null && rate > 0 ? (rate * 24).toFixed(2) + '%' : '—'
      const forecastEnd = projectedEnd === null ? null : Math.max(pct, projectedEnd)
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, [
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' } }, [
          h('span', { style: { fontSize: '18px', fontWeight: 600, letterSpacing: '-0.01em' } }, windowLabel + ' ' + fmt.pct(pct) + ' ' + t('usedSuffix')),
          h('span', { style: S.hint }, accountLabel + ' · ' + resetText + ' · ' + paceText),
        ]),
        h('svg', { viewBox: '0 0 ' + width + ' ' + height, preserveAspectRatio: 'none', style: { width: '100%', height: '210px', display: 'block' } }, [
          ...yTicks.map((value) => h('line', { key: 'gy' + value, x1: padL, y1: yPct(value), x2: width - padR, y2: yPct(value), stroke: T.border, strokeWidth: '1' })),
          ...yTicks.map((value) => h('text', { key: 'ty' + value, x: padL - 6, y: yPct(value) + 3, textAnchor: 'end', fontSize: '10', fill: T.muted }, value + '%')),
          h('line', { key: 'limit', x1: padL, y1: yPct(100), x2: width - padR, y2: yPct(100), stroke: T.muted, strokeWidth: '1', strokeDasharray: '4 4' }),
          h('path', { key: 'area', d: areaPath, fill: color, fillOpacity: 0.10, stroke: 'none' }),
          h('polyline', { key: 'use', points: usageLine, fill: 'none', stroke: color, strokeWidth: '2', strokeLinejoin: 'round', strokeLinecap: 'round' }),
          forecastEnd === null ? null : h('line', {
            key: 'fc',
            x1: xAt(last.at), y1: yPct(pct), x2: xAt(endTs), y2: yPct(Math.min(yMax, forecastEnd)),
            stroke: T.warn, strokeWidth: '1.5', strokeDasharray: '5 4',
          }),
          h('circle', { key: 'lastDot', cx: xAt(last.at), cy: yPct(pct), r: '3', fill: 'none', stroke: color, strokeWidth: '2' }),
          forecastEnd === null ? null : h('circle', { key: 'endDot', cx: xAt(endTs), cy: yPct(Math.min(yMax, forecastEnd)), r: '3', fill: 'none', stroke: T.warn, strokeWidth: '2' }),
          ...points.map((point, index) => h('circle', {
            key: 'hit' + index, cx: xAt(point.at), cy: yPct(point[windowKey]), r: '7', fill: 'transparent',
          }, h('title', null, formatDate(point.at) + ' · ' + fmt.pct(point[windowKey])))),
          forecastEnd === null ? null : h('text', {
            key: 'endText', x: xAt(endTs) - 2, y: yPct(Math.min(yMax, forecastEnd)) - 8,
            textAnchor: 'end', fontSize: '10', fill: T.warn,
          }, Math.round(forecastEnd) + '%'),
          ...xTicks.map((ts, index) => h('text', {
            key: 'tx' + index, x: xAt(ts), y: height - 8,
            textAnchor: index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle',
            fontSize: '10', fill: T.muted,
          }, formatDate(ts))),
          ...xTicks.map((ts, index) => h('line', { key: 'gx' + index, x1: xAt(ts), y1: height - padB, x2: xAt(ts), y2: height - padB - 4, stroke: T.border, strokeWidth: '1' })),
        ]),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' } }, [
          h('span', { style: S.hint }, t('averaging') + ' ' + averaging + ' ' + t('perDay')),
          h('span', { style: { marginLeft: 'auto', display: 'flex', gap: '12px', alignItems: 'center', fontSize: '11px', color: T.muted } }, [
            h('span', { key: 'lu', style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } }, [h('i', { key: 'd', style: { width: '10px', height: '2px', background: color, borderRadius: '2px' } }), t('legendUsage')]),
            h('span', { key: 'lf', style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } }, [h('i', { key: 'd', style: { width: '10px', height: '2px', background: T.warn, borderRadius: '2px' } }), t('legendForecast')]),
            h('span', { key: 'll', style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } }, [h('i', { key: 'd', style: { width: '10px', height: '2px', background: T.muted, borderRadius: '2px' } }), t('legendLimit')]),
          ]),
        ]),
      ])
    }

    const ERROR_CODE_KEYS = {
      'invalid-key': 'errInvalidKey',
      'not-subscribed': 'errNotSubscribed',
      auth: 'errAuth',
      quota: 'errQuota',
      'rate-limit': 'errRateLimit',
    }

    function errorText(t, code) {
      const key = code ? ERROR_CODE_KEYS[code] : null
      return key ? t(key) : ''
    }

    function alertLabel(t, alert) {
      if (!alert) return ''
      return t(alert.level === 'crit' ? 'alertCrit' : 'alertWarn') + ' · ' + t(alert.window) + ' ' + fmt.pct(alert.pct)
    }

    function StatePill({ key, state, t }) {
      const label = t(state)
      const tone = state === 'ready' ? 'ok' : state === 'auth-blocked' || state === 'exhausted' ? 'err' : 'warn'
      return h('span', { key, style: { ...S.pill, color: toneColor(tone) } }, [
        h('i', { key: 'd', style: { ...S.dot, background: toneColor(tone) } }),
        label,
      ])
    }

    function Table({ head, rows }) {
      return h('div', { style: S.tableWrap }, h('table', { style: S.table }, [
        h('thead', { key: 'h' }, h('tr', null, head.map((label, index) => h('th', { key: `${index}-${label}`, style: S.th }, label)))),
        h('tbody', { key: 'b' }, rows),
      ]))
    }

    // Defensive view of the status document: a corrupted state file or a
    // partial payload must degrade the panel, never blank it out.
    function asArray(value) { return Array.isArray(value) ? value : [] }
    function asObject(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : null }
    function numOrNull(value) { return typeof value === 'number' && Number.isFinite(value) ? value : null }
    function strOrNull(value) { return typeof value === 'string' ? value : null }
    function safeWindow(value) {
      const window = asObject(value)
      if (!window) return null
      return { pct: numOrNull(window.pct), resetsAt: strOrNull(window.resetsAt), status: strOrNull(window.status) }
    }
    function safeUsage(value) {
      const usage = asObject(value)
      if (!usage) return null
      return { rolling: safeWindow(usage.rolling), weekly: safeWindow(usage.weekly), monthly: safeWindow(usage.monthly) }
    }
    function safeProjection(value) {
      const projection = asObject(value)
      if (!projection) return {}
      const out = {}
      for (const key of ['rolling', 'weekly', 'monthly']) {
        const entry = asObject(projection[key])
        if (!entry) continue
        out[key] = { pct: numOrNull(entry.pct), ratePerHour: numOrNull(entry.ratePerHour), etaMs: numOrNull(entry.etaMs) }
      }
      return out
    }
    function safeAlert(value) {
      const alert = asObject(value)
      if (!alert) return null
      const level = alert.level === 'crit' ? 'crit' : alert.level === 'warn' ? 'warn' : null
      if (level === null) return null
      return { level, window: strOrNull(alert.window) ?? 'unknown', pct: numOrNull(alert.pct) ?? 0, etaMs: numOrNull(alert.etaMs) }
    }
    function safeSample(value) {
      const sample = asObject(value)
      if (!sample) return null
      return {
        at: numOrNull(sample.at), model: strOrNull(sample.model), hitPct: numOrNull(sample.hitPct),
        ttftMs: numOrNull(sample.ttftMs), throughputTps: numOrNull(sample.throughputTps),
        inputTokens: numOrNull(sample.inputTokens) ?? 0, cacheReadTokens: numOrNull(sample.cacheReadTokens) ?? 0,
        outputTokens: numOrNull(sample.outputTokens) ?? 0, costUsd: numOrNull(sample.costUsd),
      }
    }
    function safeAccount(value, index) {
      const account = asObject(value)
      if (!account) return null
      const id = strOrNull(account.id) || 'account-' + (index + 1)
      return {
        id, label: strOrNull(account.label) || id, plan: strOrNull(account.plan) ?? 'go',
        enabled: account.enabled !== false, state: strOrNull(account.state) ?? 'ready',
        keyConfigured: typeof account.keyConfigured === 'boolean' ? account.keyConfigured : null,
        usageError: strOrNull(account.usageError),
        usedPct: numOrNull(account.usedPct), checkedAt: numOrNull(account.checkedAt),
        usage: safeUsage(account.usage), alert: safeAlert(account.alert),
        errorCode: strOrNull(account.errorCode), lastError: strOrNull(account.lastError),
        history: asArray(account.history)
          .filter((point) => asObject(point) !== null && numOrNull(point.at) !== null)
          .map((point) => ({ at: numOrNull(point.at), rolling: numOrNull(point.rolling), weekly: numOrNull(point.weekly), monthly: numOrNull(point.monthly) })),
        projection: safeProjection(account.projection),
      }
    }
    function safeSession(value, index) {
      const session = asObject(value)
      if (!session) return null
      return {
        id: strOrNull(session.id) || 'session-' + (index + 1), account: strOrNull(session.account),
        routeId: strOrNull(session.routeId), rotations: numOrNull(session.rotations) ?? 0,
        lastRotateAt: numOrNull(session.lastRotateAt), lastHitPct: numOrNull(session.hitPct ?? session.lastHitPct),
        lastDecision: asObject(session.lastDecision),
        samples: asArray(session.samples).map(safeSample).filter(Boolean),
      }
    }
    function safeDrift(value) {
      const drift = asObject(value)
      if (!drift) return null
      return {
        explicit: drift.explicit === true, catalog: numOrNull(drift.catalog), provider: numOrNull(drift.provider),
        missing: asArray(drift.missing).filter((id) => typeof id === 'string'),
        extra: asArray(drift.extra).filter((id) => typeof id === 'string'),
        checkedAt: numOrNull(drift.checkedAt), error: strOrNull(drift.error),
      }
    }
    function safeReport(value) {
      const report = asObject(value)
      if (!report) return null
      const data = asObject(report.data)
      return {
        range: strOrNull(report.range) ?? '7d', updatedAt: numOrNull(report.updatedAt), error: strOrNull(report.error),
        data: data ? {
          requests: numOrNull(data.requests) ?? 0,
          inputTokens: numOrNull(data.inputTokens) ?? 0,
          outputTokens: numOrNull(data.outputTokens) ?? 0,
          cacheReadTokens: numOrNull(data.cacheReadTokens) ?? 0,
          costUsd: numOrNull(data.costUsd) ?? 0,
          byDay: asArray(data.byDay).filter((entry) => asObject(entry) !== null).map((entry) => ({ day: strOrNull(entry.day) ?? '', requests: numOrNull(entry.requests) ?? 0, costUsd: numOrNull(entry.costUsd) ?? 0 })),
          byModel: asArray(data.byModel).filter((entry) => asObject(entry) !== null).map((entry) => ({ model: strOrNull(entry.model) ?? 'unknown', requests: numOrNull(entry.requests) ?? 0, costUsd: numOrNull(entry.costUsd) ?? 0 })),
        } : null,
      }
    }
    function safeUrl(value) {
      const url = strOrNull(value)
      if (url === null) return null
      return /^https?:\/\//i.test(url) ? url : null
    }
    function sanitizeStatus(value) {
      const data = asObject(value) ?? {}
      const config = asObject(data.config) ?? {}
      const catalog = asObject(data.catalog)
      const cost = asObject(data.cost)
      const update = asObject(data.update)
      return {
        ...data,
        effectiveMode: strOrNull(data.effectiveMode) ?? strOrNull(data.mode) ?? 'enabled',
        mode: strOrNull(data.mode) ?? 'enabled',
        config: {
          ...config,
          providers: asArray(config.providers).filter((id) => typeof id === 'string'),
          modelFilter: asArray(config.modelFilter).filter((id) => typeof id === 'string'),
          accounts: asArray(config.accounts).filter((entry) => asObject(entry) !== null),
          fallback: asObject(config.fallback) ?? {},
        },
        stats: {
          requests: numOrNull(asObject(data.stats)?.requests) ?? 0,
          rotations: numOrNull(asObject(data.stats)?.rotations) ?? 0,
          keeps: numOrNull(asObject(data.stats)?.keeps) ?? 0,
          creates: numOrNull(asObject(data.stats)?.creates) ?? 0,
          passes: numOrNull(asObject(data.stats)?.passes) ?? 0,
          byReason: asObject(asObject(data.stats)?.byReason) ?? {},
        },
        accounts: asArray(data.accounts).map(safeAccount).filter(Boolean),
        sessions: asArray(data.sessions).map(safeSession).filter(Boolean),
        routes: {
          providers: asArray(asObject(data.routes)?.providers).filter((entry) => asObject(entry) !== null),
          models: asArray(asObject(data.routes)?.models).filter((entry) => asObject(entry) !== null),
        },
        catalog: catalog ? {
          count: numOrNull(catalog.count) ?? 0, updatedAt: numOrNull(catalog.updatedAt), error: strOrNull(catalog.error),
          models: asArray(catalog.models).filter((entry) => asObject(entry) !== null && typeof entry.id === 'string'),
          drift: safeDrift(catalog.drift),
          newIds: asArray(catalog.newIds).filter((id) => typeof id === 'string'),
          synced: catalog.synced === true,
        } : null,
        report: safeReport(data.report),
        cost: cost ? {
          tokens: asObject(cost.tokens) ?? { total: 0 },
          costUsd: numOrNull(cost.costUsd) ?? 0,
          samples: numOrNull(cost.samples) ?? 0,
          byModel: asArray(cost.byModel).filter((entry) => asObject(entry) !== null),
        } : null,
        update: update ? { available: update.available === true, latest: strOrNull(update.latest), url: safeUrl(update.url), command: strOrNull(update.command), checkedAt: numOrNull(update.checkedAt) } : null,
        wiring: asObject(data.wiring) ?? { headers: true, stream: true, web: true },
        conflicts: { checkedAt: numOrNull(asObject(data.conflicts)?.checkedAt), packages: asArray(asObject(data.conflicts)?.packages) },
      }
    }

    function makeSection(ctx) {
      const t = makeT(ctx)

      function buildDraft(data) {
        const config = data.config ?? {}
        const accounts = (config.accounts ?? data.accounts ?? []).map((account, index) => ({
          id: account.id ?? `account-${index + 1}`,
          label: account.label ?? account.id ?? `account-${index + 1}`,
          plan: account.plan ?? 'go',
          keyRef: account.keyRef ?? `OPENCODE_API_KEY_${index + 1}`,
          enabled: account.enabled !== false,
        }))
        const fallback = data.upstream?.fallback ?? {}
        return {
          autoSwitch: config.autoSwitch !== false,
          accounts,
          activeAccount: data.pinnedAccount ?? 'auto',
          preferPrimary: data.preferPrimary === true,
          softLimitPct: config.softLimitPct ?? 90,
          exhaustedPct: config.exhaustedPct ?? 100,
          usageRefreshMs: config.usageRefreshMs ?? 600000,
          authCooldownMs: config.authCooldownMs ?? 1800000,
          modelQuarantineMs: config.modelQuarantineMs ?? 1800000,
          maxStreamAttempts: config.maxStreamAttempts ?? 3,
          fallbackProvider: fallback.provider ?? '',
          fallbackModel: fallback.model ?? '',
          fallbackOnCapacity: fallback.onCapacity === true,
          mode: data.mode ?? 'enabled',
          warmThresholdPct: config.warmThresholdPct ?? 30,
          minRotationGapMs: config.minRotationGapMs ?? 60000,
          cacheTtlMs: config.cacheTtlMs ?? 3600000,
          speedGate: config.speedGate !== false,
          slowTtftMs: config.slowTtftMs ?? 15000,
          slowTps: config.slowTps ?? 30,
          slowStreak: config.slowStreak ?? 2,
          prefixTracking: config.prefixTracking !== false,
          poolEnabled: config.poolEnabled !== false,
          poolMinHitPct: config.poolMinHitPct ?? 60,
          allowCoexistence: config.allowCoexistence === true,
          foreignHeader: config.foreignHeader ?? 'respect',
          debug: false,
          providerId: config.providerId ?? 'opencode-go',
          baseURL: config.baseURL ?? '',
          apiKeyRef: config.apiKeyRef ?? 'OPENCODE_API_KEY',
          providersText: (config.providers ?? ['opencode-go']).join(','),
          maxSamples: config.maxSamples ?? 20,
          maxSessions: config.maxSessions ?? 200,
          usageStaleMs: config.usageStaleMs ?? 3600000,
          rateLimitCooldownMs: config.rateLimitCooldownMs ?? 60000,
          consoleRefreshMs: config.consoleRefreshMs ?? 5000,
          competitorCheckMs: config.competitorCheckMs ?? 30000,
          poolTtlMs: config.poolTtlMs ?? 3600000,
          poolMaxEntries: config.poolMaxEntries ?? 20,
          models: (Array.isArray(config.modelFilter) && config.modelFilter.length > 0)
            ? [...config.modelFilter]
            : null,
          catalogSync: config.catalogSync === true,
          catalogRefreshMs: config.catalogRefreshMs ?? 3600000,
          reportUrl: config.reportUrl ?? '',
          reportRefreshMs: config.reportRefreshMs ?? 600000,
          statePath: config.statePath ?? '',
        }
      }

      function renderPanel(props) {
        const status = useStatus()
        const data = sanitizeStatus(status.data)
        const [draft, setDraft] = React.useState(null)
        const [keyInputs, setKeyInputs] = React.useState({})
        const [saved, setSaved] = React.useState(null)
        const [modelSearch, setModelSearch] = React.useState('')
        const [modelApply, setModelApply] = React.useState({ status: 'idle', note: '' })
        const [tab, setTab] = React.useState(typeof props?.initialTab === 'string' ? props.initialTab : 'accounts')
        const [trendWindow, setTrendWindow] = React.useState('monthly')
        const [updateDismissed, setUpdateDismissed] = React.useState(false)
        const [updateCopied, setUpdateCopied] = React.useState(false)

        if (!data) {
          return h('div', { style: S.root }, [
            h('div', { key: 'empty', style: S.empty },
              status.error ? `${t('error')}: ${status.error}` : t('loading')),
          ])
        }

        const mode = data.effectiveMode ?? data.mode ?? 'enabled'
        const modeLabel = mode === 'observe' ? t('modeObserve') : mode === 'dryRun' ? t('modeDryRun') : t('modeEnabled')
        const conflicts = data.conflicts?.packages ?? []
        const sessions = data.sessions ?? []
        const accounts = data.accounts ?? []
        const stats = data.stats ?? {}
        const wiring = data.wiring ?? { headers: true, stream: true, web: true }
        const wired = wiring.headers === true && wiring.stream === true
        const providers = data.config?.providers ?? []
        const active = data.activeAccount
        const now = Date.now()
        const reasons = Object.entries(stats.byReason ?? {})
          .filter(([reason]) => reason !== 'warm')
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)

        const form = draft ?? buildDraft(data)

        // Every Field without an explicit hint looks one up by its key.
        const activeLang = activeLocaleId(ctx)
        switchLabels = activeLang.startsWith('zh') ? { on: '开', off: '关' } : { on: 'on', off: 'off' }
        hintFor = (key) => {
          const table = HINTS[activeLang] ?? HINTS.en
          return table[FIELD_ALIASES[key] ?? key] ?? ''
        }

        // Token-weighted decode speed, robust against batched tiny replies.
        const pillSamples = []
        for (const session of sessions) {
          for (const sample of session.samples ?? []) {
            if (typeof sample.throughputTps !== 'number' || sample.throughputTps <= 0) continue
            if ((sample.outputTokens ?? 0) < 8) continue
            pillSamples.push({ at: sample.at ?? 0, tps: sample.throughputTps, out: sample.outputTokens })
          }
        }
        pillSamples.sort((x, y) => y.at - x.at)
        const pillTokens = pillSamples.slice(0, 10)
        let pillOut = 0
        let pillSeconds = 0
        for (const entry of pillTokens) {
          pillOut += entry.out
          pillSeconds += entry.out / entry.tps
        }
        const latestTps = pillOut > 0 && pillSeconds > 0
          ? Math.round((pillOut / pillSeconds) * 10) / 10
          : null
        const patchDraft = (patch) => setDraft({ ...form, ...patch })
        const updateAccount = (index, patch) => setDraft({
          ...form,
          accounts: form.accounts.map((account, i) => (i === index ? { ...account, ...patch } : account)),
        })
        const addAccount = () => {
          const added = form.accounts.length + 1
          setDraft({
            ...form,
            accounts: [...form.accounts, {
              id: `account-${added}-${Date.now().toString(36)}`,
              label: `账号 ${added}`,
              plan: 'go',
              keyRef: `OPENCODE_API_KEY_${added}`,
            }],
          })
        }
        const moveAccount = (index, delta) => {
          const target = index + delta
          if (target < 0 || target >= form.accounts.length) return
          const next = [...form.accounts]
          const [item] = next.splice(index, 1)
          next.splice(target, 0, item)
          setDraft({ ...form, accounts: next })
        }
        const removeAccount = (index) => setDraft({
          ...form,
          accounts: form.accounts.filter((_, i) => i !== index),
        })
        const buildConfigPatch = () => {
          const patch = {
            autoSwitch: form.autoSwitch === true,
            accounts: form.accounts,
            activeAccount: form.activeAccount,
            preferPrimary: form.preferPrimary === true,
            softLimitPct: Number(form.softLimitPct),
            exhaustedPct: Number(form.exhaustedPct),
            usageRefreshMs: Number(form.usageRefreshMs),
            authCooldownMs: Number(form.authCooldownMs),
            modelQuarantineMs: Number(form.modelQuarantineMs),
            maxStreamAttempts: Number(form.maxStreamAttempts),
            fallback: {
              provider: form.fallbackProvider === '' ? null : form.fallbackProvider,
              model: form.fallbackModel === '' ? null : form.fallbackModel,
              onCapacity: form.fallbackOnCapacity === true,
            },
            mode: form.mode,
            warmThresholdPct: Number(form.warmThresholdPct),
            minRotationGapMs: Number(form.minRotationGapMs),
            cacheTtlMs: Number(form.cacheTtlMs),
            speedGate: form.speedGate === true,
            slowTtftMs: Number(form.slowTtftMs),
            slowTps: Number(form.slowTps),
            slowStreak: Number(form.slowStreak),
            prefixTracking: form.prefixTracking === true,
            poolEnabled: form.poolEnabled === true,
            poolMinHitPct: Number(form.poolMinHitPct),
            allowCoexistence: form.allowCoexistence === true,
            foreignHeader: form.foreignHeader,
            debug: form.debug === true,
            providerId: form.providerId,
            baseURL: form.baseURL,
            apiKeyRef: form.apiKeyRef,
            providers: String(form.providersText ?? '').split(',').map((item) => item.trim()).filter((item) => item !== ''),
            maxSamples: Number(form.maxSamples),
            maxSessions: Number(form.maxSessions),
            usageStaleMs: Number(form.usageStaleMs),
            rateLimitCooldownMs: Number(form.rateLimitCooldownMs),
            consoleRefreshMs: Number(form.consoleRefreshMs),
            competitorCheckMs: Number(form.competitorCheckMs),
            poolTtlMs: Number(form.poolTtlMs),
            poolMaxEntries: Number(form.poolMaxEntries),
            catalogSync: form.catalogSync === true,
            catalogRefreshMs: Number(form.catalogRefreshMs),
            reportUrl: form.reportUrl,
            reportRefreshMs: Number(form.reportRefreshMs),
          }
          if (form.statePath !== '') patch.statePath = form.statePath
          return patch
        }
        const flushKeys = async (accountList) => {
          for (const entry of accountList) {
            const key = keyInputs[entry.id]
            if (typeof key !== 'string' || key === '') continue
            await statusStore.act({ action: 'set-key', accountId: entry.id, key })
            setKeyInputs((current) => ({ ...current, [entry.id]: '' }))
          }
        }
        const saveConfig = () => {
          const patch = buildConfigPatch()
          setSaved('saving')
          void statusStore.act({ action: 'config', patch }).then(async () => {
            // A key typed on a card should not be lost by pressing Save.
            await flushKeys(form.accounts)
            setSaved('saved')
            setDraft(null)
          })
        }

        const blocks = []
        const byTab = { overview: [], accounts: [], quota: [], models: [], advanced: [] }

        blocks.push(h('header', { key: 'head', style: { ...S.head, alignItems: 'flex-start' } }, [
          h('div', { key: 'titles', style: { flex: '1 1 auto', minWidth: 0 } }, [
            h('h1', { key: 't', style: S.title }, t('title')),
            h('div', { key: 's', style: S.sub }, t('subtitle')),
          ]),
          h('div', { key: 'pills', style: S.pills }, [
            h('span', { key: 'mode', style: S.pill }, [
              h('i', { key: 'd', style: { ...S.dot, background: mode === 'enabled' ? T.ok : T.warn } }),
              `${t('mode')} · ${modeLabel}`,
            ]),
            h('span', { key: 'active', style: S.pill }, [
              h('i', { key: 'd', style: { ...S.dot, background: active === null ? T.idle : T.ok } }),
              `${t('current')} · ${active ?? t('autoLabel')}`,
            ]),
            h('span', { key: 'tps', style: S.pill }, `↯ ${fmt.tps(latestTps)} t/s`),
          ]),
        ]))

        blocks.push(h('div', {
          key: 'quick',
          style: {
            display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap',
            padding: '8px 12px', border: `1px solid ${T.border}`, borderRadius: '10px', background: T.layer1,
          },
        }, [
          h('span', { key: 'auto', style: { display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' } }, [
            h('span', { key: 'l', style: { color: T.text } }, t('autoSwitch')),
            h(Switch, {
              key: 'sw',
              checked: data.autoSwitch !== false,
              onChange: (value) => void statusStore.act({ action: 'config', patch: { autoSwitch: value } }),
            }),
          ]),
          h('span', { key: 'sep', style: { width: '1px', height: '16px', background: T.border } }),
          h('span', { key: 'master', style: { display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' } }, [
            h('span', { key: 'l', style: { color: T.text } }, t('modeLabel')),
            h(Switch, {
              key: 'sw',
              checked: mode === 'enabled',
              onChange: (value) => void statusStore.act({ action: 'config', patch: { mode: value ? 'enabled' : 'observe' } }),
            }),
          ]),
          h('span', {
            key: 'note',
            style: { marginLeft: 'auto', color: T.muted, fontSize: '11px' },
          }, conflicts.length > 0
            ? `${t('conflicts')} · ${conflicts.map((item) => item.name).join(', ')}`
            : t('modeHintShort')),
        ]))

        if (!wired) blocks.push(h('div', { key: 'wiring', style: S.bannerErr }, t('wiringFailed')))
        if (conflicts.length > 0) blocks.push(h('div', { key: 'cf', style: S.bannerWarn }, t('conflictWarn')))
        if (status.error) blocks.push(h('div', { key: 'stale', style: S.bannerWarn }, `${t('stale')} (${status.error})`))
        if (status.actionError) {
          blocks.push(h('div', { key: 'action-error', style: S.bannerErr }, `${t('configFailed')}: ${status.actionError}`))
        }
        if (data.diagnostics?.duplicateRows > 1) {
          blocks.push(h('div', { key: 'dup', style: S.bannerWarn }, t('duplicateWarning')))
        }
        if (status.notice === 'restart') {
          blocks.push(h('div', { key: 'notice', style: S.bannerWarn }, t('restartNotice')))
        }

        // accounts: one card per account, draft-first so a freshly added
        // account shows up before it has any server-side state.
        const statusById = new Map(accounts.map((entry) => [entry.id, entry]))
        const orderedIds = [...form.accounts.map((entry) => entry.id)]
        for (const entry of accounts) if (!orderedIds.includes(entry.id)) orderedIds.push(entry.id)
        const orderedAccounts = orderedIds
          .map((id) => ({ id, form: form.accounts.find((entry) => entry.id === id) ?? null, status: statusById.get(id) ?? null }))
          .sort((a, b) => (a.id === active ? 0 : 1) - (b.id === active ? 0 : 1))
        const accountCards = orderedAccounts.map((entry) => {
          const status = entry.status
          const formAccount = entry.form
          const formIndex = formAccount ? form.accounts.indexOf(formAccount) : -1
          const configured = status ? status.keyConfigured : null
          const label = formAccount?.label ?? status?.label ?? entry.id
          const quotaBox = (key, name, window, kind) => h('div', {
            key,
            style: {
              display: 'flex', flexDirection: 'column', gap: '4px',
              background: T.base, border: `1px solid ${T.border}`, borderRadius: '8px', padding: '8px 10px',
            },
          }, QuotaBar({ key: 'bar', label: name, pct: window?.pct, kind, resetsAt: window?.resetsAt }))
          return h('div', {
            key: entry.id,
            style: {
              ...S.account,
              opacity: formAccount?.enabled === false ? 0.55 : 1,
              border: entry.id === active ? `1px solid ${T.border2}` : `1px solid ${T.border}`,
            },
          }, [
            h('div', { key: 'top', style: { ...S.accountTop, alignItems: 'center' } }, [
              h('span', { key: 'av', style: S.avatar }, String(label).slice(0, 1).toUpperCase()),
              h('div', { key: 'names', style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } }, [
                h('div', { key: 'n', style: S.accountName }, label),
                h('div', { key: 'm', style: { ...S.accountMeta, display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' } }, [
                  status
                    ? h('i', { key: 'k', style: { ...S.dot, width: '6px', height: '6px', background: configured === false ? T.warn : T.ok } })
                    : h('span', { key: 'new', style: S.tag }, t('unsaved')),
                  status
                    ? configured === true ? t('keyReadyShort') : configured === false ? t('keyMissingShort') : t('keyUnknown')
                    : null,
                  status?.checkedAt ? h('span', { key: 'c' }, '· ' + t('checkedAgo') + ' ' + fmt.ago(status.checkedAt, now)) : null,
                ]),
              ]),
              h('div', { key: 'act', style: { marginLeft: 'auto', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, [
                status && status.id === active ? h('span', { key: 'cur', style: S.tag }, t('current')) : null,
                status ? StatePill({ key: 'st', state: status.state, t }) : null,
                status?.alert
                  ? h('span', {
                    key: 'al',
                    style: { ...S.tag, color: status.alert.level === 'crit' ? T.error : T.warn, borderColor: status.alert.level === 'crit' ? T.error : T.warn },
                  }, '▲ ' + alertLabel(t, status.alert))
                  : null,
                formAccount && formAccount.enabled === false ? h('span', { key: 'off', style: S.tag }, t('disabledChip')) : null,
                formAccount
                  ? h('span', { key: 'en', style: { display: 'flex', alignItems: 'center', gap: '5px' } }, [
                    h('span', { key: 'l', style: { fontSize: '11px', color: T.muted } }, t('enabledLabel')),
                    Switch({ key: 'sw', checked: formAccount.enabled !== false, onChange: (value) => updateAccount(formIndex, { enabled: value }) }),
                  ])
                  : null,
                status ? Btn({
                  key: 'use',
                  label: t('switch'),
                  disabled: status.id === active,
                  onClick: () => void statusStore.act({ action: 'switch', accountId: status.id }),
                }) : null,
                status ? Btn({ key: 'probe', label: '↻', onClick: () => void statusStore.act({ action: 'probe', accountId: status.id }) }) : null,
              ]),
            ]),
            status && (status.errorCode || status.lastError)
              ? h('div', { key: 'err', style: { fontSize: '11.5px', color: status.errorCode ? T.warn : T.muted } },
                errorText(t, status.errorCode) || String(status.lastError ?? ''))
              : null,
            status?.usageError && !status.usage
              ? h('div', { key: 'qerr', style: { fontSize: '11.5px', color: T.warn } },
                t('usageFailed') + ' · ' + status.usageError)
              : null,
            status
              ? h('div', { key: 'q', style: { ...S.quotas, gap: '10px' } }, [
                quotaBox('r', t('rolling'), status.usage?.rolling, 'rolling'),
                quotaBox('w', t('weekly'), status.usage?.weekly, 'weekly'),
                quotaBox('m', t('monthly'), status.usage?.monthly, 'monthly'),
              ])
              : h('div', { key: 'q', style: S.hint }, t('newAccountHint')),
            formAccount
              ? h('div', { key: 'edit', style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr)', gap: '10px 14px' } }, [
                Field({ key: 'label', label: t('account') }, TextInput({
                  value: formAccount.label,
                  onChange: (value) => updateAccount(formIndex, { label: value }),
                })),
                Field({
                  key: 'secret',
                  label: t('apiKeyLabel'),
                  hint: configured === true ? t('keyReady') : configured === false ? t('keyMissing') : undefined,
                }, TextInput({
                  value: keyInputs[entry.id] ?? '',
                  type: 'password',
                  placeholder: configured === true ? t('keyStored') : 'sk-…',
                  onChange: (value) => setKeyInputs({ ...keyInputs, [entry.id]: value }),
                })),
              ])
              : null,
            h('div', { key: 'actions', style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } }, [
              formAccount
                ? Btn({
                  key: 'save-key',
                  label: t('saveKey'),
                  variant: 'primary',
                  disabled: (keyInputs[entry.id] ?? '') === '',
                  onClick: () => {
                    const key = keyInputs[entry.id]
                    const run = async () => {
                      // The account must exist in the Host before its key can be stored.
                      if (!status) {
                        await statusStore.act({ action: 'config', patch: buildConfigPatch() })
                        setDraft(null)
                      }
                      await statusStore.act({ action: 'set-key', accountId: entry.id, key })
                      setKeyInputs((current) => ({ ...current, [entry.id]: '' }))
                    }
                    void run()
                  },
                })
                : null,
              h('span', { key: 'sp', style: { flex: '1 1 auto' } }),
              formAccount ? Btn({ key: 'up', label: '↑', variant: 'ghost', disabled: formIndex === 0, onClick: () => moveAccount(formIndex, -1) }) : null,
              formAccount ? Btn({ key: 'down', label: '↓', variant: 'ghost', disabled: formIndex === form.accounts.length - 1, onClick: () => moveAccount(formIndex, 1) }) : null,
              formAccount
                ? Btn({
                  key: 'rm',
                  label: t('remove'),
                  variant: 'ghost',
                  onClick: () => {
                    // A never-saved account only lives in the draft.
                    if (status) void statusStore.act({ action: 'remove-account', accountId: entry.id }).then(() => setDraft(null))
                    else removeAccount(formIndex)
                  },
                })
                : null,
            ]),
          ])
        })

        byTab.accounts.push(Card({
          key: 'accounts',
          title: `${t('accounts')}`,
          sub: String(orderedAccounts.length),
          actions: [
            Btn({ key: 'add', label: '+ ' + t('addAccount'), onClick: addAccount }),
            draft !== null ? Btn({ key: 'save', label: t('saveConfig'), variant: 'primary', onClick: saveConfig }) : null,
            draft !== null ? Btn({ key: 'reset', label: t('resetConfig'), variant: 'ghost', onClick: () => setDraft(null) }) : null,
            Btn({ key: 'u', label: t('refreshUsage'), onClick: () => void statusStore.act({ action: 'refresh-usage' }) }),
            Btn({ key: 'c', label: t('refreshCatalog'), onClick: () => void statusStore.act({ action: 'refresh-catalog' }) }),
          ],
          children: accountCards.length > 0
            ? [
              h('div', { key: 'order', style: { ...S.hint } },
                t('fallbackOrder') + '：' + form.accounts.map((entry) => entry.label || entry.id).join(' → ')),
              draft !== null ? h('div', { key: 'dirty', style: { ...S.bannerWarn } }, t('unsavedChanges')) : null,
              ...accountCards,
            ]
            : h('div', { key: 'e', style: S.empty }, t('noTraffic')),
        }))

        if (!updateDismissed && data.update?.available === true) {
          const copy = () => {
            try {
              const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null
              if (clipboard && typeof clipboard.writeText === 'function') {
                void clipboard.writeText(String(data.update.command ?? '')).then(() => setUpdateCopied(true)).catch(() => {})
                return
              }
            } catch {
              // Clipboard may be blocked; the command stays visible in the title.
            }
          }
          blocks.push(h('div', {
            key: 'update',
            style: { ...S.bannerWarn, display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
          }, [
            h('span', { key: 't' }, t('updateAvailable') + ' ' + (data.update.latest ?? '')),
            data.update.url
              ? h('a', {
                key: 'v',
                href: data.update.url,
                target: '_blank',
                rel: 'noopener noreferrer',
                style: { color: T.text, fontSize: '12px', textDecoration: 'underline' },
              }, t('updateView'))
              : null,
            data.update.command
              ? Btn({ key: 'c', label: updateCopied ? t('updateCopied') : t('updateCopy'), onClick: copy })
              : null,
            Btn({ key: 'x', label: t('updateLater'), variant: 'ghost', onClick: () => setUpdateDismissed(true) }),
          ]))
        }

        blocks.push(h('div', { key: 'tabs', style: S.tabs }, [
          [['accounts', t('tabAccounts')], ['overview', t('tabOverview')], ['quota', t('tabQuota')], ['models', t('tabModels')], ['advanced', t('tabConfig')]]
            .map(([id, label]) => h('button', {
              key: id,
              type: 'button',
              style: tab === id ? S.tabActive : S.tab,
              onClick: () => setTab(id),
            }, label)),
        ]))

        // KPI row: the four numbers people open this panel for
        {
          const hitValues = sessions.map((session) => session.lastHitPct).filter((value) => typeof value === 'number')
          const hitAvg = hitValues.length > 0 ? hitValues.reduce((sum, value) => sum + value, 0) / hitValues.length : null
          const activeLabel = accounts.find((account) => account.id === active)?.label ?? t('autoLabel')
          byTab.overview.unshift(h('div', { key: 'kpi', style: S.kpiRow }, [
            Kpi({ key: 'r', label: t('kpiRequests'), value: fmt.int(stats.requests ?? 0), hint: `${fmt.int(stats.rotations ?? 0)} ${t('rotations')}` }),
            Kpi({ key: 'h', label: t('kpiHit'), value: fmt.pct(hitAvg) }),
            Kpi({ key: 'c', label: t('kpiCost'), value: fmt.usd(data.cost?.costUsd ?? 0), hint: `${fmt.int(data.cost?.samples ?? 0)} ${t('calls')}` }),
            Kpi({ key: 'a', label: t('kpiCurrent'), value: activeLabel, hint: `${accounts.length} ${t('accounts')}` }),
          ]))
        }

        // overview: only once something has actually been routed
        const requests = stats.requests ?? 0
        if (requests > 0) byTab.overview.push(Card({
          key: 'overview',
          title: t('decisionsTitle'),
          children: [
            h('div', { key: 'chips', style: { display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'baseline' } }, [
              [t('creates'), stats.creates],
              [t('keeps'), stats.keeps],
              [t('rotations'), stats.rotations],
              [t('passes'), stats.passes],
            ].map(([label, value]) => h('span', { key: label, style: { display: 'inline-flex', alignItems: 'baseline', gap: '6px' } }, [
              h('b', { key: 'v', style: { fontSize: '17px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' } }, fmt.int(value ?? 0)),
              h('span', { key: 'l', style: S.hint }, label),
            ]))),
            Object.keys(stats.byReason ?? {}).length > 0
              ? h('div', { key: 'why', style: S.hint }, Object.entries(stats.byReason ?? {})
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8)
                .map(([reason, count]) => reasonText(ctx, reason) + ' ×' + count)
                .join(' · '))
              : null,
          ],
        }))

        // sessions
        const sessionRows = sessions.map((session) => {
          const last = session.samples?.[session.samples.length - 1] ?? {}
          const trend = (session.samples ?? []).slice(-5).map((sample) => fmt.pct(sample.hitPct)).join(' → ')
          const tokens = `${fmt.int(last.cacheReadTokens ?? 0)} / ${fmt.int((last.cacheReadTokens ?? 0) + (last.inputTokens ?? 0))} ${t('tokens')}`
          const hitColor = typeof session.lastHitPct === 'number'
            ? (session.lastHitPct >= 50 ? T.ok : T.warn)
            : T.muted
          return h('tr', {
            key: (session.account ?? '') + ':' + session.id,
            title: (trend || '—') + ' · ' + reasonText(ctx, session.lastDecision?.reason),
          }, [
            h('td', { key: 'a', style: S.td }, h('span', { style: S.mono }, session.account ?? '—')),
            h('td', { key: 's', style: { ...S.td, maxWidth: '190px', overflow: 'hidden', textOverflow: 'ellipsis' } }, h('span', { style: S.mono }, session.id)),
            h('td', { key: 'r', style: { ...S.td, maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' } }, h('span', { style: { ...S.mono, color: T.muted } }, fmt.route(session.routeId))),
            h('td', { key: 'h', style: S.td }, [
              h('div', { key: 'p', style: { color: hitColor } }, fmt.pct(session.lastHitPct)),
              h('div', { key: 't', style: S.hint }, tokens),
            ]),
            h('td', { key: 'sp', style: S.td }, [
              h('div', { key: 'tt', style: { color: T.muted } }, fmt.ms(last.ttftMs)),
              h('div', { key: 'tp', style: S.hint }, fmt.tps(last.throughputTps) + ' t/s'),
            ]),
            h('td', { key: 'ro', style: S.td }, [
              h('div', { key: 'c' }, String(session.rotations ?? 0)),
              h('div', { key: 'w', style: S.hint }, session.lastRotateAt ? fmt.ago(session.lastRotateAt, now) : t('never')),
            ]),
          ])
        })

        byTab.overview.push(Card({
          key: 'sessions',
          title: `≡ ${t('sessions')}`,
          sub: sessions.length > 0 ? String(sessions.length) : undefined,
          children: sessions.length === 0
            ? h('div', { key: 'e', style: S.empty }, [
              h('span', { key: 'a' }, t('noTraffic')),
              h('span', { key: 'b' }, t('noTrafficHint')),
              h('span', { key: 'c', style: S.mono }, providers.join(', ') || '—'),
            ])
            : Table({
              head: [t('account'), t('session'), t('route'), t('hit'), t('ttft') + ' / ' + t('tps'), t('rotationsCol')],
              rows: sessionRows,
            }),
        }))

        // recent requests with per-call cost
        const recentSamples = sessions
          .flatMap((session) => (session.samples ?? []).map((sample) => ({ ...sample, account: session.account, sessionId: session.id })))
          .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
          .slice(0, 10)
        if (recentSamples.length > 0) {
          byTab.overview.push(Card({
            key: 'recent',
            title: `${t('recentRequests')}`,
            sub: String(recentSamples.length),
            children: Table({
              head: [t('time'), t('account'), t('model'), t('tokens'), t('hit'), t('tps'), t('cost')],
              rows: recentSamples.map((sample) => h('tr', { key: `${sample.sessionId}:${sample.at}` }, [
                h('td', { key: 'w', style: { ...S.td, color: T.muted } }, fmt.ago(sample.at, now)),
                h('td', { key: 'a', style: S.td }, h('span', { style: S.mono }, sample.account ?? '—')),
                h('td', { key: 'm', style: S.td }, h('span', { style: S.mono }, sample.model ?? '—')),
                h('td', { key: 'k', style: S.td }, `${fmt.int(sample.inputTokens ?? 0)} / ${fmt.int(sample.cacheReadTokens ?? 0)} / ${fmt.int(sample.outputTokens ?? 0)}`),
                h('td', { key: 'h', style: S.td }, fmt.pct(sample.hitPct)),
                h('td', { key: 't', style: { ...S.td, color: T.muted } }, fmt.tps(sample.throughputTps)),
                h('td', { key: 'c', style: S.td }, fmt.usd(sample.costUsd)),
              ])),
            }),
          }))
        }

        // measured usage
        const cost = data.cost
        if (cost && cost.samples > 0) {
          const modelLines = (cost.byModel ?? []).slice(0, 4).map((entry) => h('div', {
            key: entry.model,
            style: { ...S.row, justifyContent: 'space-between', fontSize: '12px', borderTop: `1px solid ${T.border}`, paddingTop: '6px' },
          }, [
            h('span', { key: 'm', style: S.mono }, entry.model),
            h('span', { key: 'x', style: { color: T.muted } },
              `${entry.calls} ${t('calls')} · ${fmt.int((entry.inputTokens ?? 0) + (entry.cacheReadTokens ?? 0) + (entry.outputTokens ?? 0))} ${t('tokens')}`),
            h('span', { key: 'c', style: S.mono }, fmt.usd(entry.costUsd)),
          ]))
          byTab.quota.push(Card({
            key: 'usage',
            title: `▤ ${t('usage')}`,
            children: [
              h('div', { key: 'st', style: S.stats }, [
                Stat({ key: 'a', label: t('tokens'), value: fmt.int(cost.tokens?.total ?? 0) }),
                Stat({ key: 'b', label: t('cost'), value: fmt.usd(cost.costUsd) }),
                Stat({ key: 'c', label: t('calls'), value: fmt.int(cost.samples) }),
              ]),
              ...modelLines,
            ],
          }))
        }

        // official report
        const report = data.report
        if (report) {
          const reportData = report.data
          const tokenTotal = reportData
            ? (reportData.inputTokens ?? 0) + (reportData.outputTokens ?? 0) + (reportData.cacheReadTokens ?? 0)
            : 0
          const modelLines = (reportData?.byModel ?? []).slice(0, 5).map((entry) => h('div', {
            key: entry.model,
            style: { ...S.row, justifyContent: 'space-between', fontSize: '12px', borderTop: `1px solid ${T.border}`, paddingTop: '6px' },
          }, [
            h('span', { key: 'm', style: S.mono }, entry.model),
            h('span', { key: 'x', style: { color: T.muted } }, `${entry.requests} ${t('reportRequests')}`),
            h('span', { key: 'c', style: S.mono }, fmt.usd(entry.costUsd)),
          ]))
          byTab.quota.push(Card({
            key: 'report',
            title: `$ ${t('report')}`,
            sub: `${t('reportNote')} · ${report.updatedAt ? fmt.ago(report.updatedAt, now) : t('never')}`,
            actions: Seg({
              key: 'seg',
              value: report.range,
              options: ['7d', '30d', '90d'].map((range) => ({ value: range, label: range })),
              onChange: (range) => void statusStore.act({ action: 'report', range }),
            }),
            children: reportData && reportData.requests > 0
              ? [
                h('div', { key: 'st', style: S.stats }, [
                  Stat({ key: 'a', label: t('reportRequests'), value: fmt.int(reportData.requests) }),
                  Stat({ key: 'b', label: t('reportTokens'), value: fmt.int(tokenTotal) }),
                  Stat({ key: 'c', label: t('reportCost'), value: fmt.usd(reportData.costUsd) }),
                ]),
                ...modelLines,
                report.error ? h('div', { key: 'e', style: { fontSize: '12px', color: T.error } }, report.error) : null,
              ]
              : h('div', { key: 'e', style: S.empty }, t('reportEmpty')),
          }))
        }

        // usage trend + projected exhaustion, from the recorded /usage snapshots
        if (accounts.length > 0) {
          byTab.quota.push(Card({
            key: 'trend',
            title: '📈 ' + t('trendTitle'),
            actions: Seg({
              key: 'tw',
              value: trendWindow,
              options: [['rolling', t('rolling')], ['weekly', t('weekly')], ['monthly', t('monthly')]].map(function (pair) { return { value: pair[0], label: pair[1] } }),
              onChange: (value) => setTrendWindow(value),
            }),
            children: accounts.map((account) => h('div', {
              key: 'acct-' + account.id,
              style: { ...S.account, gap: '8px' },
            }, [
              TrendChart({
                key: 'chart',
                accountLabel: account.label ?? account.id,
                windowLabel: t(trendWindow),
                history: account.history ?? [],
                windowKey: trendWindow,
                now,
                resetsAt: Date.parse(String(account.usage?.[trendWindow]?.resetsAt ?? '')),
                projection: account.projection?.[trendWindow] ?? null,
                currentPct: account.usage?.[trendWindow]?.pct,
                t,
              }),
            ])),
          }))

          // official daily cost series + month-end projection (settled console data)
          ;(function officialTrend() {
            const report = data.report
            const days = (report?.data?.byDay ?? []).slice().sort((a, b) => (a.day < b.day ? -1 : 1))
            if (days.length < 2) return
            const nowDate = new Date(now)
            const monthPrefix = nowDate.toISOString().slice(0, 7)
            let monthToDate = 0
            for (const entry of days) {
              if (String(entry.day).startsWith(monthPrefix)) monthToDate += entry.costUsd ?? 0
            }
            const todayKey = nowDate.toISOString().slice(0, 10)
            const settledDays = days.filter((entry) => entry.day < todayKey)
            const tail = (settledDays.length >= 2 ? settledDays : days).slice(-7)
            const avg = tail.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0) / Math.max(1, tail.length)
            const monthEnd = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() + 1, 0, 23, 59, 59)
            const dayMs = 86_400_000
            const daysLeft = Math.max(0, Math.ceil((monthEnd - now) / dayMs))
            const projected = monthToDate + avg * daysLeft
            const color = T.ok
            const width = 640
            const height = 200
            const padL = 46
            const padR = 54
            const padT = 12
            const padB = 26
            const x0 = Date.parse(days[0].day)
            const x1 = Math.max(monthEnd, Date.parse(days[days.length - 1].day) + dayMs)
            const peak = days.reduce((max, entry) => Math.max(max, entry.costUsd ?? 0), 0)
            const yMax = Math.max(0.01, Math.max(peak, avg) * 1.15)
            const xAt = (at) => padL + ((at - x0) / (x1 - x0)) * (width - padL - padR)
            const yAt = (value) => padT + (1 - Math.min(yMax, Math.max(0, value)) / yMax) * (height - padT - padB)
            const fmtDay = (ts) => {
              try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) } catch { return '' }
            }
            const line = days.map((entry) => xAt(Date.parse(entry.day)).toFixed(1) + ',' + yAt(entry.costUsd ?? 0).toFixed(1)).join(' ')
            const lastDay = days[days.length - 1]
            const yTicks = [0, yMax / 2, yMax]
            const xTicks = [0, 1 / 3, 2 / 3, 1].map((ratio) => x0 + (x1 - x0) * ratio)
            byTab.quota.push(Card({
              key: 'officialTrend',
              title: '🧾 ' + t('officialTrendTitle'),
              actions: Seg({
                key: 'range',
                value: report?.range ?? '7d',
                options: ['7d', '30d', '90d'].map((range) => ({ value: range, label: range })),
                onChange: (range) => void statusStore.act({ action: 'report', range }),
              }),
              children: [
                h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' } }, [
                  h('span', { style: { fontSize: '18px', fontWeight: 600 } }, fmt.usd(monthToDate) + ' ' + t('monthToDate')),
                  h('span', { style: S.hint }, t('perDayLabel') + ' ' + fmt.usd(avg) + ' · ' + t('monthProjected') + ' ' + fmt.usd(projected) + (daysLeft > 0 ? ' · ' + t('daysLeft') + ' ' + daysLeft + 'd' : '')),
                ]),
                h('svg', { viewBox: '0 0 ' + width + ' ' + height, preserveAspectRatio: 'none', style: { width: '100%', height: '200px', display: 'block' } }, [
                  ...yTicks.map((value, index) => h('line', { key: 'gy' + index, x1: padL, y1: yAt(value), x2: width - padR, y2: yAt(value), stroke: T.border, strokeWidth: '1' })),
                  ...yTicks.map((value, index) => h('text', { key: 'ty' + index, x: padL - 6, y: yAt(value) + 3, textAnchor: 'end', fontSize: '10', fill: T.muted }, fmt.usd(value))),
                  h('path', { key: 'area', d: 'M ' + xAt(x0).toFixed(1) + ' ' + yAt(days[0].costUsd ?? 0).toFixed(1) + ' L ' + days.slice(1).map((entry) => xAt(Date.parse(entry.day)).toFixed(1) + ' ' + yAt(entry.costUsd ?? 0).toFixed(1)).join(' L ') + ' L ' + xAt(Date.parse(lastDay.day)).toFixed(1) + ' ' + yAt(0).toFixed(1) + ' L ' + xAt(x0).toFixed(1) + ' ' + yAt(0).toFixed(1) + ' Z', fill: color, fillOpacity: 0.10 }),
                  h('polyline', { key: 'line', points: line, fill: 'none', stroke: color, strokeWidth: '2', strokeLinejoin: 'round', strokeLinecap: 'round' }),
                  daysLeft === 0 ? null : h('line', { key: 'fc', x1: xAt(Date.parse(lastDay.day)), y1: yAt(avg), x2: xAt(monthEnd), y2: yAt(avg), stroke: T.warn, strokeWidth: '1.5', strokeDasharray: '5 4' }),
                  h('circle', { key: 'dot', cx: xAt(Date.parse(lastDay.day)), cy: yAt(lastDay.costUsd ?? 0), r: '3', fill: 'none', stroke: color, strokeWidth: '2' }),
                  ...days.map((entry, index) => h('circle', {
                    key: 'hit' + index, cx: xAt(Date.parse(entry.day)), cy: yAt(entry.costUsd ?? 0), r: '7', fill: 'transparent',
                  }, h('title', null, fmtDay(Date.parse(entry.day)) + ' · ' + fmt.usd(entry.costUsd ?? 0)))),
                  ...xTicks.map((ts, index) => h('text', { key: 'tx' + index, x: xAt(ts), y: height - 8, textAnchor: index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle', fontSize: '10', fill: T.muted }, fmtDay(ts))),
                ]),
              ],
            }))
          })()

          const windows = [['rolling', t('rolling')], ['weekly', t('weekly')], ['monthly', t('monthly')]]
          const projectionRows = []
          for (const account of accounts) {
            for (const [key, label] of windows) {
              const projection = account.projection?.[key] ?? null
              const etaMs = projection && typeof projection.etaMs === 'number' ? projection.etaMs : null
              const resetsAt = Date.parse(String(account.usage?.[key]?.resetsAt ?? ''))
              const lasts = etaMs !== null && Number.isFinite(resetsAt) && now + etaMs > resetsAt
              projectionRows.push(h('tr', { key: account.id + ':' + key }, [
                h('td', { key: 'a', style: S.td }, h('span', { style: S.mono }, account.label ?? account.id)),
                h('td', { key: 'w', style: S.td }, label),
                h('td', { key: 'p', style: S.td }, fmt.pct(account.usage?.[key]?.pct)),
                h('td', { key: 'r', style: { ...S.td, color: T.muted } }, projection ? (projection.ratePerHour > 0 ? '+' + projection.ratePerHour.toFixed(1) + ' %/h' : t('notRising')) : '—'),
                h('td', { key: 'e', style: S.td }, etaMs === null ? (projection ? t('notRising') : '—') : lasts ? t('lastsUntilReset') : fmt.countdown(now + etaMs, now)),
              ]))
            }
          }
          byTab.quota.push(Card({
            key: 'projection',
            title: '⏳ ' + t('projectionTitle'),
            children: Table({
              head: [t('account'), t('window'), t('hit'), t('ratePerHour'), t('etaLabel')],
              rows: projectionRows,
            }),
          }))
        }

        // configuration
        const keyConfiguredOf = (id) => accounts.find((entry) => entry.id === id)?.keyConfigured ?? null


        const modelSection = (function modelVisibility() {
            const allModels = data.catalog?.models ?? []
            const allIds = allModels.map((model) => model.id)
            const visible = new Set(
              Array.isArray(form.models) && form.models !== null
                ? form.models
                : allIds,
            )
            const needle = modelSearch.trim().toLowerCase()
            const filtered = needle === ''
              ? allModels
              : allModels.filter((model) => model.id.toLowerCase().includes(needle)
                || String(model.name ?? '').toLowerCase().includes(needle))
            const toggle = (id) => {
              const next = new Set(visible)
              if (next.has(id)) next.delete(id)
              else next.add(id)
              patchDraft({ models: [...next] })
            }
            const applyVisibility = async () => {
              const ids = [...visible].filter((id) => allIds.includes(id))
              const payload = ids.length === allIds.length ? [] : ids
              setModelApply({ status: 'busy', note: '' })
              try {
                const response = await fetch(STATUS_PATH, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ action: 'models', selected: payload }),
                })
                const body = await response.json().catch(() => null)
                if (!response.ok) throw new Error(body?.message ?? `HTTP ${response.status}`)
                if (body?.applied === false) throw new Error(body?.reason ?? 'not applied')
                setModelApply({ status: 'done', note: `${body?.count ?? ids.length}` })
                await statusStore.refresh()
                setTimeout(() => setModelApply({ status: 'idle', note: '' }), 2500)
              } catch (error) {
                setModelApply({ status: 'error', note: String(error?.message ?? error).slice(0, 160) })
              }
            }
            const newIds = Array.isArray(data.catalog?.newIds) ? data.catalog.newIds : []
            return h('div', { key: 'models' }, [
              h('div', { key: 'head', style: { display: 'flex', alignItems: 'center', gap: '10px', margin: '2px 0 4px', flexWrap: 'wrap' } }, [
                h('span', { key: 'c', style: { fontSize: '13px', fontWeight: 600 } }, `${visible.size} / ${allIds.length}`),
                data.catalog?.updatedAt
                  ? h('span', { key: 'u', style: S.hint }, t('catalogUpdated') + ' ' + fmt.ago(data.catalog.updatedAt, now))
                  : null,
                h('span', { key: 'a', style: { marginLeft: 'auto', display: 'flex', gap: '6px' } }, [
                  h(Btn, { key: 'refresh', label: t('refreshNow'), onClick: () => void statusStore.act({ action: 'refresh-catalog' }) }),
                  h(Btn, { key: 'all', label: t('modelAll'), onClick: () => patchDraft({ models: allIds }) }),
                  h(Btn, { key: 'none', label: t('modelNone'), onClick: () => patchDraft({ models: [] }) }),
                ]),
              ]),
              newIds.length > 0
                ? h('div', {
                  key: 'new',
                  style: { ...S.bannerWarn, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
                }, [
                  h('span', { key: 't' }, `${t('newModels')} · ${newIds.length}`),
                  h('span', {
                    key: 'ids',
                    style: { ...S.hint, flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                  }, newIds.join(', ')),
                  h(Btn, {
                    key: 'add',
                    label: t('addNewModels'),
                    onClick: () => {
                      const base = Array.isArray(form.models) && form.models !== null ? form.models : allIds
                      const payload = [...new Set([...base, ...newIds])]
                      void statusStore.act({ action: 'models', selected: payload })
                    },
                  }),
                ])
                : null,
              (function driftLine() {
                const drift = data.catalog?.drift
                if (!drift) return null
                const parts = []
                if (drift.explicit) {
                  parts.push(`${drift.provider ?? 0} / ${drift.catalog ?? 0}`)
                  if ((drift.missing ?? []).length > 0) parts.push(`${t('missing')} ${drift.missing.length}`)
                  if ((drift.extra ?? []).length > 0) parts.push(`${t('extra')} ${drift.extra.length}`)
                } else {
                  parts.push(t('driftNone'))
                }
                return h('div', { key: 'drift', style: { ...S.hint, display: 'flex', alignItems: 'center', gap: '8px', margin: '2px 0 6px', flexWrap: 'wrap' } }, [
                  h('span', { key: 't' }, `${t('modelDrift')} · ${parts.join(' · ')}`),
                  drift.explicit && ((drift.missing ?? []).length > 0 || (drift.extra ?? []).length > 0)
                    ? Btn({
                      key: 'sync',
                      label: t('syncModels'),
                      onClick: () => void statusStore.act({ action: 'sync-models' }),
                    })
                    : null,
                ])
              })(),
              h('div', { key: 'hint', style: S.hint }, t('modelHint')),
              h('div', { key: 'search', style: { margin: '8px 0 6px' } }, TextInput({
                value: modelSearch,
                placeholder: t('modelSearch'),
                onChange: setModelSearch,
              })),
              h('div', {
                key: 'list',
                style: {
                  display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: '0 16px', maxHeight: '240px', overflowY: 'auto',
                  border: `1px solid ${T.border}`, borderRadius: '8px', padding: '6px 10px',
                },
              }, filtered.length === 0
                ? [h('span', { key: 'e', style: S.hint }, t('modelEmpty'))]
                : filtered.map((model) => h('label', {
                  key: model.id,
                  style: { display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12px', padding: '3px 0', cursor: 'pointer', minWidth: 0 },
                }, [
                  h('input', {
                    key: 'i',
                    type: 'checkbox',
                    checked: visible.has(model.id),
                    onChange: () => toggle(model.id),
                  }),
                  h('span', { key: 'id', style: { ...S.mono, color: T.text, flex: '0 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, model.id),
                  // The gateway's display name carries the release date
                  // ("DeepSeek V4.1 Flash 1214") and is often the only place a
                  // new model is recognisable; showing only the id made it look
                  // like the old model was still the newest one.
                  model.name && model.name !== model.id
                    ? h('span', {
                      key: 'name',
                      title: model.name,
                      style: { ...S.hint, flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    }, model.name)
                    : null,
                  h('span', { key: 'price', style: { ...S.hint, flex: 'none' } },
                    model.cost?.input != null ? `${model.cost.input}/${model.cost.output ?? '-'}` : ''),
                  h('span', { key: 'ctx', style: { ...S.hint, marginLeft: 'auto', flex: 'none' } },
                    model.contextWindow ? `${Math.round(model.contextWindow / 1000)}k` : ''),
                ]))),
              h('div', { key: 'apply', style: { display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' } }, [
                Btn({
                  key: 'a',
                  label: modelApply.status === 'busy' ? t('applying') : t('modelApply'),
                  variant: 'primary',
                  disabled: modelApply.status === 'busy',
                  onClick: () => void applyVisibility(),
                }),
                modelApply.status === 'done'
                  ? h('span', { key: 'ok', style: { fontSize: '12px', color: T.ok } }, `✓ ${t('applied')} · ${modelApply.note}`)
                  : modelApply.status === 'error'
                    ? h('span', { key: 'err', style: { fontSize: '12px', color: T.error } }, modelApply.note)
                    : h('span', { key: 'n', style: S.hint }, t('modelPickerNote')),
              ]),
            ])
          })()



        const configBody = [
          h('div', {
            key: 'groups',
            style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '0 18px' },
          }, [
          h('div', { key: 'failover' }, [
            h('div', { key: 't', style: { ...S.cardTitle, margin: '14px 0 8px' } }, t('groupFailover')),
            h('div', { key: 'g', style: S.grid2 }, [
              Field({ key: 'active', label: t('activeAccountLabel') }, Select({
                value: form.activeAccount,
                options: [
                  { value: 'auto', label: t('autoLabel') },
                  ...form.accounts.map((account) => ({ value: account.id, label: account.label })),
                ],
                onChange: (value) => patchDraft({ activeAccount: value }),
              })),
              Field({ key: 'preferPrimary', label: t('preferPrimary') }, Switch({
                checked: form.preferPrimary === true,
                onChange: (value) => patchDraft({ preferPrimary: value }),
              })),
              Field({ key: 'soft', label: t('softLimitPct') }, NumInput({
                value: form.softLimitPct, min: 1, max: 100,
                onChange: (value) => patchDraft({ softLimitPct: value }),
              })),
              Field({ key: 'ex', label: t('exhaustedPct') }, NumInput({
                value: form.exhaustedPct, min: 1, max: 100,
                onChange: (value) => patchDraft({ exhaustedPct: value }),
              })),
              Field({ key: 'usage', label: t('usageRefreshMs') }, NumInput({
                value: Math.round(Number(form.usageRefreshMs) / 1000), min: 30, max: 3600,
                onChange: (value) => patchDraft({ usageRefreshMs: value * 1000 }),
              })),
              Field({ key: 'auth', label: t('authCooldownMs') }, NumInput({
                value: Math.round(Number(form.authCooldownMs) / 60000), min: 0, max: 1440,
                onChange: (value) => patchDraft({ authCooldownMs: value * 60000 }),
              })),
              Field({ key: 'q', label: t('modelQuarantineMs') }, NumInput({
                value: Math.round(Number(form.modelQuarantineMs) / 60000), min: 0, max: 1440,
                onChange: (value) => patchDraft({ modelQuarantineMs: value * 60000 }),
              })),
              Field({ key: 'att', label: t('maxStreamAttempts') }, NumInput({
                value: form.maxStreamAttempts, min: 1, max: 6,
                onChange: (value) => patchDraft({ maxStreamAttempts: value }),
              })),
              Field({ key: 'fbc', label: t('fallbackOnCapacity') }, Switch({
                checked: form.fallbackOnCapacity,
                onChange: (value) => patchDraft({ fallbackOnCapacity: value }),
              })),
              Field({ key: 'fbp', label: t('fallbackProvider') }, (() => {
                const known = Array.isArray(data.routes?.providers) ? data.routes.providers : []
                if (known.length === 0) {
                  return TextInput({
                    value: form.fallbackProvider,
                    placeholder: 'deepseek-account',
                    onChange: (value) => patchDraft({ fallbackProvider: value }),
                  })
                }
                const options = known
                  .filter((entry) => typeof entry?.id === 'string' && entry.id !== '')
                  .map((entry) => ({
                    value: entry.id,
                    label: entry.name && entry.name !== entry.id ? `${entry.name} (${entry.id})` : entry.id,
                  }))
                if (form.fallbackProvider !== '' && !options.some((option) => option.value === form.fallbackProvider)) {
                  options.unshift({ value: form.fallbackProvider, label: `${form.fallbackProvider} · ${t('fallbackUnlisted')}` })
                }
                options.unshift({ value: '', label: t('fallbackNone') })
                return Select({
                  value: form.fallbackProvider,
                  options,
                  // A model that does not belong to the new route would fall
                  // through to a silent miss, so clear it and let the picker ask.
                  onChange: (value) => patchDraft({
                    fallbackProvider: value,
                    ...(form.fallbackModel !== '' && value !== ''
                      && !(Array.isArray(data.routes?.models) ? data.routes.models : [])
                        .some((entry) => entry.provider === value && entry.id === form.fallbackModel)
                      ? { fallbackModel: '' }
                      : {}),
                  }),
                })
              })()),
              Field({ key: 'fbm', label: t('fallbackModel') }, (() => {
                const all = Array.isArray(data.routes?.models) ? data.routes.models : []
                if (all.length === 0) {
                  return TextInput({
                    value: form.fallbackModel,
                    placeholder: 'deepseek-flash',
                    onChange: (value) => patchDraft({ fallbackModel: value }),
                  })
                }
                const scoped = form.fallbackProvider === ''
                  ? all
                  : all.filter((entry) => entry.provider === form.fallbackProvider)
                const options = scoped
                  .filter((entry) => typeof entry?.id === 'string' && entry.id !== '')
                  .map((entry) => ({
                    value: entry.id,
                    label: entry.name && entry.name !== entry.id ? `${entry.name} (${entry.id})` : entry.id,
                  }))
                if (form.fallbackModel !== '' && !options.some((option) => option.value === form.fallbackModel)) {
                  options.unshift({ value: form.fallbackModel, label: `${form.fallbackModel} · ${t('fallbackUnlisted')}` })
                }
                options.unshift({ value: '', label: t('fallbackNone') })
                return Select({
                  value: form.fallbackModel,
                  options,
                  onChange: (value) => patchDraft({ fallbackModel: value }),
                })
              })()),
            ]),
          ]),
          h('div', { key: 'routing' }, [
            h('div', { key: 't', style: { ...S.cardTitle, margin: '14px 0 8px' } }, t('groupRouting')),
            h('div', { key: 'g', style: S.grid2 }, [
              Field({ key: 'mode', label: t('modeLabel') }, Select({
                value: form.mode,
                options: [
                  { value: 'enabled', label: t('modeOptEnabled') },
                  { value: 'observe', label: t('modeOptObserve') },
                  { value: 'dryRun', label: t('modeOptDryRun') },
                ],
                onChange: (value) => patchDraft({ mode: value }),
              })),
              Field({ key: 'warm', label: t('warmThresholdPct') }, NumInput({
                value: form.warmThresholdPct, min: 0, max: 100,
                onChange: (value) => patchDraft({ warmThresholdPct: value }),
              })),
              Field({ key: 'gap', label: t('minRotationGapMs') }, NumInput({
                value: Math.round(Number(form.minRotationGapMs) / 1000), min: 0, max: 86400,
                onChange: (value) => patchDraft({ minRotationGapMs: value * 1000 }),
              })),
              Field({ key: 'ttl', label: t('cacheTtlMs') }, NumInput({
                value: Math.round(Number(form.cacheTtlMs) / 60000), min: 0, max: 10080,
                onChange: (value) => patchDraft({ cacheTtlMs: value * 60000 }),
              })),
              Field({ key: 'speed', label: t('speedGate') }, Switch({
                checked: form.speedGate,
                onChange: (value) => patchDraft({ speedGate: value }),
              })),
              Field({ key: 'st', label: t('slowTtftMs') }, NumInput({
                value: form.slowTtftMs, min: 1000, max: 600000, step: 500,
                onChange: (value) => patchDraft({ slowTtftMs: value }),
              })),
              Field({ key: 'sps', label: t('slowTps') }, NumInput({
                value: form.slowTps, min: 1, max: 10000,
                onChange: (value) => patchDraft({ slowTps: value }),
              })),
              Field({ key: 'ss', label: t('slowStreak') }, NumInput({
                value: form.slowStreak, min: 1, max: 10,
                onChange: (value) => patchDraft({ slowStreak: value }),
              })),
              Field({ key: 'pre', label: t('prefixTracking') }, Switch({
                checked: form.prefixTracking,
                onChange: (value) => patchDraft({ prefixTracking: value }),
              })),
              Field({ key: 'pool', label: t('poolEnabled') }, Switch({
                checked: form.poolEnabled,
                onChange: (value) => patchDraft({ poolEnabled: value }),
              })),
              Field({ key: 'pmin', label: t('poolMinHitPct') }, NumInput({
                value: form.poolMinHitPct, min: 0, max: 100,
                onChange: (value) => patchDraft({ poolMinHitPct: value }),
              })),
              Field({ key: 'co', label: t('allowCoexistence') }, Switch({
                checked: form.allowCoexistence,
                onChange: (value) => patchDraft({ allowCoexistence: value }),
              })),
              Field({ key: 'fh', label: t('foreignHeader') }, Select({
                value: form.foreignHeader,
                options: [{ value: 'respect', label: 'respect' }, { value: 'override', label: 'override' }],
                onChange: (value) => patchDraft({ foreignHeader: value }),
              })),
              Field({ key: 'dbg', label: t('debug') }, Switch({
                checked: form.debug,
                onChange: (value) => patchDraft({ debug: value }),
              })),
            ]),
          ]),
          ]),
          h('details', { key: 'adv', style: S.details }, [
            h('summary', { key: 's', style: S.summary }, t('advanced')),
            h('div', { key: 'g', style: { ...S.grid2, marginTop: '10px' } }, [
              Field({ key: 'p', label: 'providerId' }, TextInput({ value: form.providerId, onChange: (value) => patchDraft({ providerId: value }) })),
              Field({ key: 'b', label: 'baseURL' }, TextInput({ value: form.baseURL, onChange: (value) => patchDraft({ baseURL: value }) })),
              Field({ key: 'k', label: 'apiKeyRef' }, TextInput({ value: form.apiKeyRef, onChange: (value) => patchDraft({ apiKeyRef: value }) })),
              Field({ key: 'pr', label: 'providers' }, TextInput({ value: form.providersText, onChange: (value) => patchDraft({ providersText: value }) })),
              Field({ key: 'ms', label: 'maxSamples' }, NumInput({ value: form.maxSamples, min: 1, max: 100, onChange: (value) => patchDraft({ maxSamples: value }) })),
              Field({ key: 'mse', label: 'maxSessions' }, NumInput({ value: form.maxSessions, min: 1, max: 2000, onChange: (value) => patchDraft({ maxSessions: value }) })),
              Field({ key: 'us', label: 'usageStaleMs' }, NumInput({ value: form.usageStaleMs, min: 60000, max: 604800000, step: 60000, onChange: (value) => patchDraft({ usageStaleMs: value }) })),
              Field({ key: 'rl', label: 'rateLimitCooldownMs' }, NumInput({ value: form.rateLimitCooldownMs, min: 1000, max: 3600000, step: 1000, onChange: (value) => patchDraft({ rateLimitCooldownMs: value }) })),
              Field({ key: 'cr', label: 'consoleRefreshMs' }, NumInput({ value: form.consoleRefreshMs, min: 1000, max: 120000, step: 500, onChange: (value) => patchDraft({ consoleRefreshMs: value }) })),
              Field({ key: 'cc', label: 'competitorCheckMs' }, NumInput({ value: form.competitorCheckMs, min: 5000, max: 600000, step: 1000, onChange: (value) => patchDraft({ competitorCheckMs: value }) })),
              Field({ key: 'pt', label: 'poolTtlMs' }, NumInput({ value: form.poolTtlMs, min: 60000, max: 604800000, step: 60000, onChange: (value) => patchDraft({ poolTtlMs: value }) })),
              Field({ key: 'pm', label: 'poolMaxEntries' }, NumInput({ value: form.poolMaxEntries, min: 1, max: 200, onChange: (value) => patchDraft({ poolMaxEntries: value }) })),
              Field({ key: 'cs', label: 'catalogSync' }, Switch({ checked: form.catalogSync, onChange: (value) => patchDraft({ catalogSync: value }) })),
              Field({ key: 'cm', label: 'catalogRefreshMs' }, NumInput({ value: form.catalogRefreshMs, min: 60000, max: 604800000, step: 60000, onChange: (value) => patchDraft({ catalogRefreshMs: value }) })),
              Field({ key: 'ru', label: 'reportUrl' }, TextInput({ value: form.reportUrl, onChange: (value) => patchDraft({ reportUrl: value }) })),
              Field({ key: 'rm', label: 'reportRefreshMs' }, NumInput({ value: form.reportRefreshMs, min: 60000, max: 604800000, step: 60000, onChange: (value) => patchDraft({ reportRefreshMs: value }) })),
              Field({ key: 'sp', label: 'statePath' }, TextInput({ value: form.statePath, onChange: (value) => patchDraft({ statePath: value }) })),
            ]),
          ]),
          h('div', { key: 'act', style: { ...S.row, marginTop: '14px' } }, [
            Btn({ key: 'save', label: t('saveConfig'), variant: 'primary', onClick: saveConfig }),
            Btn({ key: 'reset', label: t('resetConfig'), variant: 'ghost', onClick: () => setDraft(null) }),
            saved === 'saved' ? h('span', { key: 'ok', style: { fontSize: '12px', color: T.ok } }, t('configSaved')) : null,
            saved === 'saving' ? h('span', { key: 'sv', style: { fontSize: '12px', color: T.muted } }, t('loading')) : null,
          ]),
        ]

        byTab.advanced.push(Card({ key: 'config', title: `⚙ ${t('configTitle')}`, children: configBody }))

        const catalog = data.catalog
        byTab.models.push(Card({
          key: 'modelSettings',
          title: `≣ ${t('modelVisibility')}`,
          children: [modelSection],
        }))

        // Render every panel once and toggle visibility: switching tabs is then
        // instant, and nothing loses its local state when the user comes back.
        for (const id of ['overview', 'accounts', 'quota', 'models', 'advanced']) {
          if (byTab[id].length === 0) continue
          blocks.push(h('div', {
            key: `panel-${id}`,
            style: { display: tab === id ? 'contents' : 'none' },
          }, byTab[id]))
        }

        blocks.push(h('div', { key: 'foot', style: S.foot }, [
          h('span', { key: 'up' }, `${t('uptime')} ${fmt.ago(data.startedAt, now)}`),
          catalog ? h('span', { key: 'cat' }, `${t('catalog')}: ${catalog.count} ${t('catalogLine')}`) : null,
          h('span', { key: 'v', style: { marginLeft: 'auto' } }, `v${data.plugin?.version ?? ''}`),
        ]))

        return h('div', { style: S.root }, blocks)
      }

      function Panel(props) {
        useLocaleRevision(ctx)
        try {
          return renderPanel(props)
        } catch (error) {
          const message = String(error?.message ?? error).slice(0, 240)
          return h('div', { style: S.root }, [
            h('div', { key: 'err', style: S.bannerErr }, `${t('renderFailed')}: ${message}`),
          ])
        }
      }
      Panel.displayName = 'OpenCodeCacheRouterPanel'
      return Panel
    }

    function makeFooter(ctx) {
      const t = makeT(ctx)

      function Footer({ wide }) {
        useLocaleRevision(ctx)
        const status = useStatus()
        const data = sanitizeStatus(status.data)
        const accounts = data?.accounts ?? []
        const active = data?.activeAccount
        const [viewId, setViewId] = React.useState(null)
        const activeIndex = Math.max(0, accounts.findIndex((entry) => entry.id === active))
        const viewIndex = viewId === null ? activeIndex : Math.max(0, accounts.findIndex((entry) => entry.id === viewId))
        const shown = accounts[viewIndex] ?? accounts[0] ?? null
        const label = shown?.label ?? t('autoLabel')
        const showArrows = accounts.length > 1
        const cycle = (delta) => {
          if (!showArrows) return
          setViewId(accounts[(viewIndex + delta + accounts.length) % accounts.length].id)
        }
        const shownActive = shown !== null && shown.id === active

        let tps = null
        let latestAt = -1
        for (const session of data?.sessions ?? []) {
          for (const sample of session.samples ?? []) {
            if (typeof sample.throughputTps === 'number' && (sample.at ?? 0) > latestAt) {
              latestAt = sample.at ?? 0
              tps = sample.throughputTps
            }
          }
        }

        const open = () => {
          try {
            ctx.layout?.selectPanel?.('opencode-cache-router')
          } catch {
            // Navigation is best effort.
          }
        }

        const monthly = shown?.usage?.monthly?.pct
        const tone = shown?.alert
          ? (shown.alert.level === 'crit' ? T.error : T.warn)
          : typeof monthly === 'number'
            ? (monthly >= 95 ? T.error : monthly >= 80 ? T.warn : T.ok)
            : T.idle

        if (wide === false) {
          return h('button', {
            type: 'button',
            title: `${label} · ${t('monthly')} ${fmt.pct(monthly)}`,
            onClick: open,
            style: {
              width: '24px', height: '24px', borderRadius: '50%', border: `1px solid ${T.border}`,
              background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center',
              justifyContent: 'center', padding: 0,
            },
          }, h('i', { style: { ...S.dot, background: tone } }))
        }

        const quotaRow = (name, pct, kind) => {
          const color = quotaColor(kind, pct)
          const width = typeof pct === 'number' && Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0
          return h('div', {
            key: name,
            style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: T.muted },
          }, [
            h('span', { key: 'n', style: { width: '24px', flex: 'none', whiteSpace: 'nowrap' } }, name),
            h('span', {
              key: 'track',
              style: {
                flex: '1 1 auto', height: '6px', borderRadius: '999px', background: T.layer2,
                border: `1px solid ${T.border}`, overflow: 'hidden', boxSizing: 'border-box',
              },
            }, h('span', {
              key: 'fill',
              style: {
                display: 'block', height: '100%', width: `${width}%`,
                background: color,
                borderRadius: '999px',
                transition: 'width .3s',
              },
            })),
            h('span', {
              key: 'v',
              style: {
                width: '28px', flex: 'none', textAlign: 'right', fontVariantNumeric: 'tabular-nums',
                color: T.text, fontSize: '11px',
              },
            }, fmt.pct(pct)),
          ])
        }

        return h('div', {
          role: 'button',
          tabIndex: 0,
          title: `${label} · ${typeof tps === 'number' ? `${Math.round(tps)} ${t('tps')}` : '—'}`,
          onClick: open,
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              open()
            }
          },
          style: {
            display: 'flex', flexDirection: 'column', gap: '9px', width: '100%',
            boxSizing: 'border-box', padding: '11px 12px', borderRadius: '12px',
            border: `1px solid ${T.border}`, background: T.layer1, cursor: 'pointer',
            fontFamily: 'inherit', textAlign: 'left',
          },
        }, [
          h('span', {
            key: 'head',
            style: { display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 },
          }, [
            h('i', { key: 'd', style: { ...S.dot, background: tone, width: '7px', height: '7px', flex: 'none' } }),
            h('span', {
              key: 'name',
              style: { color: T.text, fontSize: '13px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, label),
            h('span', {
              key: 'speed',
              style: { marginLeft: 'auto', display: 'flex', alignItems: 'baseline', gap: '2px', flex: 'none' },
            }, typeof tps === 'number'
              ? [
                h('span', { key: 'v', style: { color: T.text, fontSize: '15px', fontWeight: 600, lineHeight: 1, letterSpacing: '-0.02em' } }, String(Math.round(tps))),
                h('span', { key: 'u', style: { color: T.muted, fontSize: '9.5px' } }, 't/s'),
              ]
              : [h('span', { key: 'v', style: { color: T.idle, fontSize: '12px' } }, '—')]),
          ]),
          h('span', {
            key: 'controls',
            style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', color: T.muted },
          }, [
            showArrows ? h('button', {
              key: 'prev', type: 'button', title: t('accounts'),
              onClick: (event) => { event.stopPropagation(); cycle(-1) },
              style: {
                width: '18px', height: '18px', borderRadius: '6px', border: `1px solid ${T.border}`,
                background: 'transparent', color: T.text, cursor: 'pointer', lineHeight: 1, padding: 0,
                fontFamily: 'inherit',
              },
            }, '‹') : null,
            showArrows ? h('span', { key: 'idx', style: { fontVariantNumeric: 'tabular-nums' } }, `${viewIndex + 1}/${accounts.length}`) : null,
            showArrows ? h('button', {
              key: 'next', type: 'button', title: t('accounts'),
              onClick: (event) => { event.stopPropagation(); cycle(1) },
              style: {
                width: '18px', height: '18px', borderRadius: '6px', border: `1px solid ${T.border}`,
                background: 'transparent', color: T.text, cursor: 'pointer', lineHeight: 1, padding: 0,
                fontFamily: 'inherit',
              },
            }, '›') : null,
            shownActive
              ? h('span', { key: 'cur', style: { ...S.tag, marginLeft: 'auto', whiteSpace: 'nowrap' } }, t('current'))
              : h('button', {
                key: 'use', type: 'button',
                style: {
                  marginLeft: 'auto', height: '18px', padding: '0 7px', borderRadius: '6px',
                  border: `1px solid ${T.border2}`, background: 'transparent', color: T.text,
                  fontSize: '10.5px', fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
                },
                onClick: (event) => {
                  event.stopPropagation()
                  if (shown) void statusStore.act({ action: 'switch', accountId: shown.id })
                },
              }, t('switchTo')),
          ]),
          h('span', {
            key: 'divider',
            style: { height: '1px', background: T.border, margin: '0 -1px' },
          }),
          h('span', { key: 'bars', style: { display: 'flex', flexDirection: 'column', gap: '7px' } }, [
            quotaRow(t('rollingShort'), shown?.usage?.rolling?.pct, 'rolling'),
            quotaRow(t('weeklyShort'), shown?.usage?.weekly?.pct, 'weekly'),
            quotaRow(t('monthlyShort'), shown?.usage?.monthly?.pct, 'monthly'),
          ]),
        ])
      }

      Footer.displayName = 'OpenCodeCacheRouterFooter'
      return Footer
    }

    function makeSidebarIcon() {
      function Icon({ size }) {
        const edge = typeof size === 'number' ? size : 18
        return h('svg', {
          width: edge,
          height: edge,
          viewBox: '0 0 24 24',
          'aria-hidden': true,
          style: { display: 'block' },
        }, [
          h('path', {
            key: 'route',
            d: 'M3.5 18 L9.5 12 L13.5 16',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
          h('circle', { key: 'node', cx: 17.5, cy: 8.5, r: 4, fill: 'none', stroke: 'currentColor', strokeWidth: 2 }),
          h('path', {
            key: 'hand',
            d: 'M17.5 6.6 V9.1 H19.9',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.6,
            strokeLinecap: 'round',
          }),
        ])
      }
      Icon.displayName = 'OpenCodeCacheRouterIcon'
      return Icon
    }

    function makePage(Panel) {
      function Page() {
        return h('div', { style: { height: '100%', overflowY: 'auto', boxSizing: 'border-box' } }, h(Panel))
      }
      Page.displayName = 'OpenCodeCacheRouterPage'
      return Page
    }

    function guard(fn) {
      try {
        return fn()
      } catch (error) {
        console.warn('opencode-cache-router: registration failed', error)
        return () => {}
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          try {
            return ctx.locale.register(NS, DICT)
          } catch {
            return undefined
          }
        }, 'opencode-cache-router: locale')

        const t = makeT(ctx)
        const Panel = makeSection(ctx)

        guard(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'opencode-cache-router',
          order: 22,
          label: () => t('nav'),
        }, Panel)))

        guard(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'opencode-cache-router',
          order: 20,
          label: () => t('nav'),
        }, makeSidebarIcon())))

        guard(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'opencode-cache-router',
        }, makePage(Panel))))

        guard(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'opencode-cache-router',
          order: 5,
          label: () => t('nav'),
        }, makeFooter(ctx))))
      },
    }
  },
})
