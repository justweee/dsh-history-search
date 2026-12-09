/**
 * Client half: a resident sidebar entry plus the full-page search panel.
 * Zero build step: the module table provides React, and every visual value comes
 * from the host theme tokens so light and dark both follow the app.
 */
window.__ModuleLoader__.load({
  id: 'ploop-history-search',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'ploop-history-search'
    const ENDPOINT = '/api/ploop-history-search'
    const DEBOUNCE_MS = 320

    const ZH = {
      metaTitle: '历史对话搜索',
      metaDescription: '只读检索本机全部会话归档：侧边栏常驻入口 + 整页搜索面板，中文子串跨工作区匹配。',
      entry: '历史对话搜索',
      title: '历史对话搜索',
      subtitle: '只读检索本机全部会话归档 · 跨工作区 · 中文片段可直接搜',
      placeholder: '输入关键词，回车搜索',
      search: '搜索',
      hint: '支持中文片段、代码名与路径；不写入任何会话文件',
      roleAll: '全部',
      roleUser: '我的提问',
      roleAssistant: '助手回答',
      tools: '含工具输出',
      caseSensitive: '区分大小写',
      regex: '正则',
      idle: '输入关键词后回车开始搜索。',
      scanning: '正在扫描归档…',
      empty: '没有找到匹配。',
      emptyHint: '可以试试更短的关键词、关闭「区分大小写」，或打开「含工具输出」。',
      failed: '检索失败',
      retry: '重试',
      openFailed: '无法打开该会话',
      openUnavailable: '客户端的会话导航服务不可用，暂时只能查看命中片段。',
      hits: '处命中',
      titleMatch: '标题命中',
      openSessionRow: '打开该会话',
      untitled: '（无标题会话）',
      workspace: '工作区',
      archives: '归档',
      scanned: '已扫描',
      took: '耗时',
      toolRole: '工具',
      userRole: '我',
      assistantRole: '助手',
      loadMore: '继续检索',
      truncated: '命中过多，仅展示部分结果',
      statsPending: '准备中',
    }
    const EN = {
      metaTitle: 'History search',
      metaDescription: 'Read-only full-text search across every local session archive: resident sidebar entry plus a full-page panel with CJK-friendly matching.',
      entry: 'History search',
      title: 'History search',
      subtitle: 'Read-only across every local session archive · all workspaces · CJK substrings',
      placeholder: 'Type a keyword, then press Enter',
      search: 'Search',
      hint: 'Matches Chinese fragments, code names and paths; never writes a session file',
      roleAll: 'All',
      roleUser: 'My prompts',
      roleAssistant: 'Assistant',
      tools: 'Tool output',
      caseSensitive: 'Case sensitive',
      regex: 'Regex',
      idle: 'Type a keyword and press Enter to search.',
      scanning: 'Scanning archives…',
      empty: 'No match.',
      emptyHint: 'Try a shorter keyword, turn off case sensitivity, or include tool output.',
      failed: 'Search failed',
      retry: 'Retry',
      openFailed: 'Could not open that session',
      openUnavailable: 'The client session navigator is unavailable, so only the matched snippet is shown.',
      hits: 'hits',
      titleMatch: 'title match',
      openSessionRow: 'Open this session',
      untitled: '(untitled session)',
      workspace: 'Workspace',
      archives: 'archives',
      scanned: 'scanned',
      took: 'took',
      toolRole: 'tool',
      userRole: 'me',
      assistantRole: 'assistant',
      loadMore: 'Continue',
      truncated: 'Too many hits; only part of the result is shown',
      statsPending: 'preparing',
    }

    const CSS = `
.phs-root{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.6}
.phs-head{padding:24px 24px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:0 0 auto}
.phs-title{margin:0;font-size:17px;font-weight:500;letter-spacing:.01em}
.phs-sub{margin:6px 0 16px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.phs-form{display:flex;gap:8px;align-items:center}
.phs-input{flex:1 1 auto;min-width:0;height:36px;padding:0 12px;font:inherit;font-size:14px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;outline:none}
.phs-input::placeholder{color:var(--dsw-alias-label-secondary)}
.phs-input:focus-visible{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent)}
.phs-btn{height:36px;padding:0 16px;font:inherit;font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;cursor:pointer;white-space:nowrap}
.phs-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-l2)}
.phs-btn:disabled{opacity:.55;cursor:default}
.phs-btn:focus-visible,.phs-row:focus-visible,.phs-chip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.phs-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px}
.phs-group{display:flex;align-items:center;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;overflow:hidden}
.phs-chip{height:30px;padding:0 12px;font:inherit;font-size:12px;color:var(--dsw-alias-label-secondary);background:transparent;border:0;cursor:pointer}
.phs-chip+.phs-chip{border-left:1px solid var(--dsw-alias-border-l1)}
.phs-chip[aria-pressed="true"]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);font-weight:500}
.phs-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:4px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}
.phs-check input{accent-color:var(--dsw-alias-brand-primary);margin:0}
.phs-note{margin:12px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary)}
.phs-note[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}
.phs-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:8px 24px 24px}
.phs-item{border-bottom:1px solid var(--dsw-alias-border-l1);padding:16px 0}
.phs-item:last-child{border-bottom:0}
.phs-item-head{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;margin-bottom:8px}
.phs-item-title{font-size:13px;font-weight:500;margin:0;overflow-wrap:anywhere}
.phs-meta{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.phs-tag{font-size:11px;padding:1px 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;color:var(--dsw-alias-label-secondary)}
.phs-row{display:block;width:100%;text-align:left;padding:8px 10px;margin:4px 0;background:transparent;border:0;border-left:2px solid var(--dsw-alias-border-l1);border-radius:0 6px 6px 0;font:inherit;cursor:pointer;color:var(--dsw-alias-label-primary)}
.phs-row:hover{background:var(--dsw-alias-bg-layer-1);border-left-color:var(--dsw-alias-brand-primary)}
.phs-snippet{font-size:13px;line-height:1.65;overflow-wrap:anywhere}
.phs-snippet mark{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, transparent);color:inherit;border-radius:2px;padding:0 1px}
.phs-foot{flex:0 0 auto;display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:8px 24px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.phs-empty{padding:48px 0;text-align:center}
.phs-empty-title{margin:0 0 8px;font-size:14px;font-weight:500;color:var(--dsw-alias-label-primary)}
.phs-empty-hint{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary)}
.phs-spacer{flex:1 1 auto}
@media (prefers-reduced-motion: no-preference){.phs-row{transition:background-color 120ms ease,border-color 120ms ease}}
`

    let translate = (key) => ZH[key] || EN[key] || key
    const services = { uiWorkspace: null }

    function t(key) {
      try {
        const value = translate(key)
        if (typeof value === 'string' && value) return value
      } catch {
        /* locale service unavailable: fall back to the baked dictionaries */
      }
      return ZH[key] || EN[key] || key
    }

    function roleLabel(role) {
      if (role === 'user') return t('userRole')
      if (role === 'tool') return t('toolRole')
      return t('assistantRole')
    }

    function formatTime(secondsEpoch) {
      if (!secondsEpoch) return ''
      const value = Number(secondsEpoch)
      if (!Number.isFinite(value) || value <= 0) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      const pad = (n) => String(n).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function Snippet(props) {
      const snippet = props.snippet || {}
      return h('div', { className: 'phs-snippet' },
        h('span', null, snippet.pre || ''),
        h('mark', null, snippet.match || ''),
        h('span', null, snippet.post || ''))
    }

    function SessionGroup(props) {
      const session = props.session
      return h('section', { className: 'phs-item' },
        h('div', { className: 'phs-item-head' },
          h('h2', { className: 'phs-item-title' }, session.title || t('untitled')),
          session.titleHit ? h('span', { className: 'phs-tag' }, t('titleMatch')) : null,
          h('span', { className: 'phs-spacer' }),
          h('span', { className: 'phs-meta' }, `${session.hitCount} ${t('hits')}`),
          h('span', { className: 'phs-meta' }, formatTime(session.mtime))),
        h('div', { className: 'phs-meta' }, session.workspaceSlug || ''),
        ...(session.hits || []).map((hit, index) => h('button', {
          key: `${session.sessionId}-${hit.seq}-${index}`,
          type: 'button',
          className: 'phs-row',
          title: t('openSessionRow'),
          onClick: () => props.onOpen(session.sessionId),
        },
          h('span', { className: 'phs-meta' }, `${roleLabel(hit.role)} · ${formatTime(hit.time)}`),
          h(Snippet, { snippet: hit.snippet }))))
    }

    function Panel() {
      const [draft, setDraft] = React.useState('')
      const [query, setQuery] = React.useState('')
      const [role, setRole] = React.useState('all')
      const [withTools, setWithTools] = React.useState(true)
      const [caseSensitive, setCaseSensitive] = React.useState(false)
      const [useRegex, setUseRegex] = React.useState(false)
      const [phase, setPhase] = React.useState('idle')
      const [sessions, setSessions] = React.useState([])
      const [summary, setSummary] = React.useState(null)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const runRef = React.useRef(0)
      const abortRef = React.useRef(null)
      const queryRef = React.useRef('')

      const cancel = React.useCallback(() => {
        if (abortRef.current) {
          abortRef.current.abort()
          abortRef.current = null
        }
      }, [])

      const runSearch = React.useCallback(async (term, options) => {
        const text = String(term || '').trim()
        if (!text) {
          setPhase('idle')
          setSessions([])
          setSummary(null)
          return
        }
        cancel()
        const run = runRef.current + 1
        runRef.current = run
        const controller = new AbortController()
        abortRef.current = controller
        setPhase('loading')
        setError('')
        setNotice('')
        setSessions([])
        setSummary(null)
        const collected = []
        const seen = new Set()
        let cursor = null
        let hitTotal = 0
        let scannedArchives = 0
        let archives = 0
        let batches = 0
        let took = 0
        try {
          for (;;) {
            const params = new URLSearchParams({ action: 'search', q: text, role, limit: '80', per: '3' })
            if (options.tools) params.set('tools', '1')
            if (options.caseSensitive) params.set('cs', '1')
            if (options.regex) params.set('regex', '1')
            if (cursor !== null) params.set('cursor', String(cursor))
            const response = await fetch(`${ENDPOINT}?${params.toString()}`, {
              method: 'GET',
              credentials: 'same-origin',
              signal: controller.signal,
            })
            const json = await response.json().catch(() => null)
            if (runRef.current !== run) return
            if (!response.ok || !json || json.ok !== true) {
              const detail = json && json.error ? json.error : `${response.status}`
              setError(detail)
              setPhase('error')
              return
            }
            batches += 1
            archives = json.archives
            took += json.tookMs || 0
            hitTotal += json.hitTotal || 0
            scannedArchives += (json.batch && json.batch.scanned) || 0
            for (const session of json.sessions || []) {
              if (seen.has(session.sessionId)) continue
              seen.add(session.sessionId)
              collected.push(session)
            }
            collected.sort((a, b) => {
              if (a.titleHit !== b.titleHit) return a.titleHit ? -1 : 1
              return (b.mtime || 0) - (a.mtime || 0)
            })
            setSessions(collected.slice())
            setSummary({ hitTotal, scannedArchives, archives, batches, took })
            if (json.done || json.cursor === null || json.cursor === undefined) {
              setPhase('done')
              return
            }
            cursor = json.cursor
            if (batches > 200) {
              setPhase('done')
              return
            }
          }
        } catch (failure) {
          if (failure && failure.name === 'AbortError') return
          if (runRef.current !== run) return
          setError(failure && failure.message ? failure.message : String(failure))
          setPhase('error')
        }
      }, [cancel, role])

      React.useEffect(() => () => {
        cancel()
      }, [cancel])

      // 过滤条件变化时用当前关键词重跑，避免结果与开关不一致。
      const firstRender = React.useRef(true)
      React.useEffect(() => {
        if (firstRender.current) {
          firstRender.current = false
          return
        }
        if (!queryRef.current) return
        runSearch(queryRef.current, { tools: withTools, caseSensitive, regex: useRegex })
      }, [role, withTools, caseSensitive, useRegex, runSearch])

      const submit = React.useCallback((event) => {
        if (event) event.preventDefault()
        const text = draft.trim()
        queryRef.current = text
        setQuery(text)
        if (!text) return
        runSearch(text, { tools: withTools, caseSensitive, regex: useRegex })
      }, [draft, runSearch, withTools, caseSensitive, useRegex])

      const openSession = React.useCallback((sessionId) => {
        const navigator = services.uiWorkspace
        if (!navigator || typeof navigator.openSession !== 'function') {
          setNotice(t('openUnavailable'))
          return
        }
        try {
          navigator.openSession(sessionId)
          setNotice('')
        } catch (failure) {
          setNotice(`${t('openFailed')}：${failure && failure.message ? failure.message : String(failure)}`)
        }
      }, [])

      const loading = phase === 'loading'
      const idle = phase === 'idle'
      const empty = phase === 'done' && sessions.length === 0

      return h('div', { className: 'phs-root' },
        h('style', null, CSS),
        h('header', { className: 'phs-head' },
          h('h1', { className: 'phs-title' }, t('title')),
          h('p', { className: 'phs-sub' }, t('subtitle')),
          h('form', { className: 'phs-form', onSubmit: submit },
            h('input', {
              className: 'phs-input',
              type: 'search',
              value: draft,
              placeholder: t('placeholder'),
              'aria-label': t('placeholder'),
              onChange: (event) => setDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Escape') {
                  setDraft('')
                  queryRef.current = ''
                  setQuery('')
                  cancel()
                  setPhase('idle')
                  setSessions([])
                  setSummary(null)
                }
              },
            }),
            h('button', { className: 'phs-btn', type: 'submit', disabled: loading || !draft.trim() }, t('search'))),
          h('div', { className: 'phs-filters' },
            h('div', { className: 'phs-group', role: 'group', 'aria-label': t('roleAll') },
              ...[['all', 'roleAll'], ['user', 'roleUser'], ['assistant', 'roleAssistant']].map(([value, label]) =>
                h('button', {
                  key: value,
                  type: 'button',
                  className: 'phs-chip',
                  'aria-pressed': role === value ? 'true' : 'false',
                  onClick: () => setRole(value),
                }, t(label)))),
            h('label', { className: 'phs-check' },
              h('input', { type: 'checkbox', checked: withTools, onChange: (event) => setWithTools(event.target.checked) }),
              t('tools')),
            h('label', { className: 'phs-check' },
              h('input', { type: 'checkbox', checked: caseSensitive, onChange: (event) => setCaseSensitive(event.target.checked) }),
              t('caseSensitive')),
            h('label', { className: 'phs-check' },
              h('input', { type: 'checkbox', checked: useRegex, onChange: (event) => setUseRegex(event.target.checked) }),
              t('regex'))),
          h('p', { className: 'phs-note', 'data-tone': error ? 'error' : 'normal' },
            error ? `${t('failed')}：${error}` : notice || t('hint'))),

        h('div', { className: 'phs-scroll' },
          idle ? h('div', { className: 'phs-empty' }, h('p', { className: 'phs-empty-title' }, t('idle'))) : null,
          empty ? h('div', { className: 'phs-empty' },
            h('p', { className: 'phs-empty-title' }, t('empty')),
            h('p', { className: 'phs-empty-hint' }, t('emptyHint'))) : null,
          sessions.map((session) => h(SessionGroup, { key: session.sessionId, session, onOpen: openSession }))),

        h('footer', { className: 'phs-foot' },
          h('span', null, summary
            ? `${t('scanned')} ${summary.scannedArchives}/${summary.archives} ${t('archives')}`
            : t('statsPending')),
          summary ? h('span', null, `${t('hits')} ${summary.hitTotal}`) : null,
          summary ? h('span', null, `${t('took')} ${summary.took}ms`) : null,
          loading ? h('span', null, t('scanning')) : null,
          error ? h('button', { type: 'button', className: 'phs-btn', onClick: () => runSearch(query, { tools: withTools, caseSensitive, regex: useRegex }) }, t('retry')) : null))
    }

    function EntryIcon(props) {
      const size = props && Number(props.size) > 0 ? Number(props.size) : 18
      try {
        return h('svg', {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: { display: 'block' },
        },
          h('circle', { cx: 10.5, cy: 10.5, r: 6.2 }),
          h('path', { d: 'M15.2 15.2 19.5 19.5' }),
          h('path', { d: 'M10.5 7.4v3.3l2.3 1.5' }))
      } catch {
        return h('span', { 'aria-hidden': true, style: { fontSize: 12 } }, 'HS')
      }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        try {
          ctx.locale.register(NS, 'zh', ZH)
          ctx.locale.register(NS, 'en', EN)
          translate = ctx.locale.bind(NS)
        } catch {
          /* keep the baked dictionaries */
        }
        try {
          services.uiWorkspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : ctx.uiWorkspace
        } catch {
          services.uiWorkspace = null
        }
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: NS,
          order: 3,
          label: () => t('entry'),
        }, EntryIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: NS,
        }, Panel))
      },
    }
  },
})
