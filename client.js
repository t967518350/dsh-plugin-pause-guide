window.__ModuleLoader__.load({
  id: 'dsh-plugin-pause-guide',
  factory(require) {
    const React = require('react')
    const { Fragment, useCallback, useEffect, useRef, useSyncExternalStore } = React

    const NS = 'pause-guide'
    const MAX_GUIDE_CHARS = 8000
    const EMPTY = Object.freeze({
      open: false,
      draft: '',
      busy: null,
      error: null,
      paused: false,
    })

    const dictionaries = {
      zh: {
        'button.guide': '引导',
        'button.pause': '暂停引导',
        'button.pausing': '正在暂停…',
        'button.pauseTitle': '暂停当前步骤，补充改进方向后继续',
        'button.guideTitle': '为下一步补充引导，或直接继续',
        'panel.title': '暂停引导',
        'panel.close': '关闭引导面板',
        'status.stopping': '正在停止当前步骤，当前进度会保留…',
        'status.resuming': '正在提交引导并继续…',
        'status.running': '当前仍在运行。请先点击输入框旁的「暂停引导」。',
        'status.paused': '已暂停，当前进度已保留。留空发送将直接继续。',
        'status.idle': '补充要求、纠偏方向或下一步重点，作为下一步指令发送。',
        'placeholder': '例如：先别改界面，优先修复登录接口的错误处理…',
        'hint': 'Ctrl / ⌘ + Enter 发送 · Esc 关闭',
        'submit.guide': '发送引导并继续',
        'submit.empty': '直接继续',
        'submit.busy': '正在继续…',
        'error.pause': '暂停失败',
        'error.resume': '提交引导失败',
        'error.unavailable': '未找到引导命令，请确认「暂停引导」插件已启用。',
        'error.noResult': '没有收到命令执行结果，请重试。',
        'error.commandFailed': '命令执行失败。',
        'error.tooLong': '引导词过长，请控制在 8000 字以内。',
      },
      en: {
        'button.guide': 'Guide',
        'button.pause': 'Pause & guide',
        'button.pausing': 'Pausing…',
        'button.pauseTitle': 'Pause the current step, add guidance, then continue',
        'button.guideTitle': 'Guide the next step, or simply continue',
        'panel.title': 'Pause & guide',
        'panel.close': 'Close guidance panel',
        'status.stopping': 'Stopping the current step. Your progress is kept…',
        'status.resuming': 'Sending your guidance and continuing…',
        'status.running': 'Still running. Click “Pause & guide” beside the composer first.',
        'status.paused': 'Paused. Your progress is kept. Send an empty guide to continue directly.',
        'status.idle': 'Add a correction, priority, or direction for what happens next.',
        'placeholder': 'e.g. Skip the UI for now and fix the login endpoint error handling first…',
        'hint': 'Ctrl / ⌘ + Enter to send · Esc to close',
        'submit.guide': 'Send guidance & continue',
        'submit.empty': 'Continue',
        'submit.busy': 'Continuing…',
        'error.pause': 'Could not pause',
        'error.resume': 'Could not send guidance',
        'error.unavailable': 'The guide command is unavailable. Make sure Pause & Guide is enabled.',
        'error.noResult': 'No command result was returned. Please try again.',
        'error.commandFailed': 'Command failed.',
        'error.tooLong': 'The guidance is too long. Keep it under 8000 characters.',
      },
    }

    function createStore() {
      const states = new Map()
      const listeners = new Set()
      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        get(sessionId) {
          return states.get(sessionId) || EMPTY
        },
        patch(sessionId, update) {
          const previous = states.get(sessionId) || EMPTY
          const next = typeof update === 'function' ? update(previous) : { ...previous, ...update }
          if (next === previous) return
          states.set(sessionId, next)
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function encodeBase64(text) {
      const bytes = new TextEncoder().encode(text)
      let binary = ''
      const chunkSize = 0x8000
      for (let index = 0; index < bytes.length; index += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
      }
      return btoa(binary)
    }

    const CSS = `
.dsh-pause-guide-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px 0 8px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 100ms ease;
}
@media (hover: hover) {
  .dsh-pause-guide-chip:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}
.dsh-pause-guide-chip[aria-expanded="true"]:not(:disabled) {
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.dsh-pause-guide-chip:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dsh-pause-guide-chip:disabled {
  opacity: 0.6;
  cursor: default;
}
.dsh-pause-guide-glyph {
  display: inline-flex;
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
}
.dsh-pause-guide-panel {
  box-sizing: border-box;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: calc(
    100% -
    var(--dsh-composer-side-clearance) -
    var(--dsh-composer-side-clearance) -
    var(--dsh-composer-dock-inset) -
    var(--dsh-composer-dock-inset) -
    var(--dsh-composer-dock-inset) -
    var(--dsh-composer-dock-inset)
  );
  max-width: calc(
    var(--dsh-composer-card-max-width) -
    var(--dsh-composer-dock-inset) -
    var(--dsh-composer-dock-inset) -
    var(--dsh-composer-dock-inset) -
    var(--dsh-composer-dock-inset)
  );
  margin: 0 auto;
  padding: 12px;
  border: 0;
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-specific-menu);
  backdrop-filter: var(--dsw-menu-backdrop-filter);
  box-shadow: var(--dsw-elevation-panel);
  color: var(--dsw-alias-label-primary);
}
.dsh-pause-guide-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.dsh-pause-guide-badge {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.dsh-pause-guide-heading {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dsh-pause-guide-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
}
.dsh-pause-guide-status {
  font-size: 12px;
  font-weight: 400;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-pause-guide-close {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
@media (hover: hover) {
  .dsh-pause-guide-close:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}
.dsh-pause-guide-close:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.dsh-pause-guide-close:disabled {
  opacity: 0.5;
  cursor: default;
}
.dsh-pause-guide-input {
  box-sizing: border-box;
  display: block;
  width: 100%;
  min-height: 76px;
  max-height: 220px;
  padding: 9px 12px;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  caret-color: var(--dsw-alias-state-business-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 20px;
  resize: vertical;
  outline: none;
}
.dsh-pause-guide-input::placeholder {
  color: var(--dsw-alias-label-tertiary);
}
.dsh-pause-guide-input:focus {
  border-color: var(--dsw-alias-state-business-primary);
  outline: 1px solid var(--dsw-alias-state-business-primary);
  outline-offset: -1px;
}
.dsh-pause-guide-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.dsh-pause-guide-meta {
  flex: 1 1 180px;
  min-width: 0;
  font-size: 11px;
  font-weight: 400;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-pause-guide-actions {
  display: flex;
  flex: 0 0 auto;
  margin-left: auto;
}
.dsh-pause-guide-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0 14px;
  border: none;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-button-info-fill);
  color: var(--dsw-alias-label-on-color);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 100ms ease;
}
@media (hover: hover) {
  .dsh-pause-guide-primary:hover:not(:disabled) {
    background: var(--dsw-alias-button-info-hover);
  }
}
.dsh-pause-guide-primary:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dsh-pause-guide-primary:disabled {
  opacity: 0.4;
  cursor: default;
}
.dsh-pause-guide-error {
  font-size: 12px;
  font-weight: 400;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
  overflow-wrap: anywhere;
}
`

    function Styles() {
      return React.createElement('style', { 'data-dsh-pause-guide': '' }, CSS)
    }

    function PauseGlyph() {
      return React.createElement('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'currentColor', 'aria-hidden': true, focusable: false,
      },
      React.createElement('rect', { x: 3.5, y: 2.5, width: 3.2, height: 11, rx: 1.6 }),
      React.createElement('rect', { x: 9.3, y: 2.5, width: 3.2, height: 11, rx: 1.6 }))
    }

    function GuideGlyph() {
      return React.createElement('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
      },
      React.createElement('path', { d: 'M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v6.3a1 1 0 0 1-1 1H8.2L5.2 13v-2.2H3.5a1 1 0 0 1-1-1z' }),
      React.createElement('path', { d: 'M5 5.6h6M5 7.9h3.6' }))
    }

    function CloseGlyph() {
      return React.createElement('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', 'aria-hidden': true, focusable: false,
      },
      React.createElement('path', { d: 'M4 4l8 8M12 4l-8 8' }))
    }

    function GuideButton(props) {
      const { sessionId, useSession, t, store, actions, buttonRef } = props
      const running = useSession((session) => session.running)
      const state = useSyncExternalStore(
        store.subscribe,
        () => store.get(sessionId),
        () => store.get(sessionId),
      )
      const wasIdle = useRef(false)

      useEffect(() => {
        if (!state.paused) {
          wasIdle.current = !running
          return
        }
        if (!running) {
          wasIdle.current = true
          return
        }
        if (wasIdle.current) {
          wasIdle.current = false
          actions.clearPaused(sessionId)
        }
      }, [running, state.paused, sessionId])

      const stopping = state.busy === 'pausing' || (running && state.paused)
      const disabled = state.busy !== null || stopping
      const label = running
        ? (stopping ? t('button.pausing') : t('button.pause'))
        : t('button.guide')
      const panelId = `dsh-pause-guide-panel-${sessionId}`

      const handleClick = () => {
        if (disabled) return
        if (running) {
          void actions.pause(sessionId)
        }
        else if (state.open) {
          actions.close(sessionId)
        }
        else {
          actions.toggle(sessionId)
        }
      }

      return React.createElement(Fragment, null,
        React.createElement(Styles),
        React.createElement('button', {
          type: 'button',
          className: 'dsh-pause-guide-chip',
          title: running ? t('button.pauseTitle') : t('button.guideTitle'),
          'aria-label': label,
          'aria-expanded': state.open,
          'aria-controls': state.open ? panelId : undefined,
          disabled,
          onClick: handleClick,
          ref: buttonRef,
        },
        React.createElement('span', { className: 'dsh-pause-guide-glyph' },
          running ? React.createElement(PauseGlyph) : React.createElement(GuideGlyph)),
        React.createElement('span', null, label)))
    }

    function GuidePanel(props) {
      const { sessionId, useSession, t, store, actions, buttonRef } = props
      const running = useSession((session) => session.running)
      const state = useSyncExternalStore(
        store.subscribe,
        () => store.get(sessionId),
        () => store.get(sessionId),
      )
      const textareaRef = useRef(null)
      const wasOpenRef = useRef(false)
      const panelId = `dsh-pause-guide-panel-${sessionId}`
      const titleId = `dsh-pause-guide-title-${sessionId}`
      const statusId = `dsh-pause-guide-status-${sessionId}`
      const metaId = `dsh-pause-guide-meta-${sessionId}`

      useEffect(() => {
        if (state.open) {
          wasOpenRef.current = true
          const frame = window.requestAnimationFrame(() => {
            textareaRef.current?.focus()
          })
          return () => window.cancelAnimationFrame(frame)
        }
        if (wasOpenRef.current) {
          wasOpenRef.current = false
          buttonRef.current?.focus()
        }
        return undefined
      }, [state.open, buttonRef])

      const send = useCallback(() => {
        if (running || store.get(sessionId).busy !== null) return
        void actions.submit(sessionId)
      }, [running, sessionId, store, actions])

      const handleKeyDown = (event) => {
        if (event.nativeEvent?.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          actions.close(sessionId)
          return
        }
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          send()
        }
      }

      if (!state.open) return null

      const stopping = state.busy === 'pausing' || (running && state.paused && state.busy === null)
      let status = t('status.idle')
      if (state.busy === 'resuming') status = t('status.resuming')
      else if (stopping) status = t('status.stopping')
      else if (running) status = t('status.running')
      else if (state.paused) status = t('status.paused')

      const sendDisabled = running || state.busy !== null
      const hasText = state.draft.trim().length > 0
      const submitLabel = state.busy === 'resuming'
        ? t('submit.busy')
        : (hasText ? t('submit.guide') : t('submit.empty'))
      const meta = `${state.draft.length > 0 ? `${state.draft.length}/${MAX_GUIDE_CHARS} · ` : ''}${t('hint')}`

      return React.createElement(Fragment, null,
        React.createElement(Styles),
        React.createElement('section', {
          id: panelId,
          className: 'dsh-pause-guide-panel',
          role: 'region',
          'aria-labelledby': titleId,
          onKeyDown: handleKeyDown,
        },
        React.createElement('div', { className: 'dsh-pause-guide-head' },
          React.createElement('span', { className: 'dsh-pause-guide-badge', 'aria-hidden': true },
            running ? React.createElement(PauseGlyph) : React.createElement(GuideGlyph)),
          React.createElement('div', { className: 'dsh-pause-guide-heading' },
            React.createElement('div', { id: titleId, className: 'dsh-pause-guide-title' }, t('panel.title')),
            React.createElement('div', {
              id: statusId,
              className: 'dsh-pause-guide-status',
              role: 'status',
              'aria-live': 'polite',
              'aria-atomic': true,
            }, status)),
          React.createElement('button', {
            type: 'button',
            className: 'dsh-pause-guide-close',
            'aria-label': t('panel.close'),
            title: t('panel.close'),
            disabled: state.busy !== null,
            onClick: () => actions.close(sessionId),
          }, React.createElement(CloseGlyph))),
        React.createElement('textarea', {
          ref: textareaRef,
          className: 'dsh-pause-guide-input',
          rows: 3,
          maxLength: MAX_GUIDE_CHARS,
          placeholder: t('placeholder'),
          'aria-labelledby': titleId,
          'aria-describedby': `${statusId} ${metaId}`,
          value: state.draft,
          onChange: (event) => actions.setDraft(sessionId, event.target.value),
        }),
        React.createElement('div', { className: 'dsh-pause-guide-foot' },
          React.createElement('span', { id: metaId, className: 'dsh-pause-guide-meta' }, meta),
          React.createElement('div', { className: 'dsh-pause-guide-actions' },
            React.createElement('button', {
              type: 'button',
              className: 'dsh-pause-guide-primary',
              disabled: sendDisabled,
              onClick: send,
            }, submitLabel))),
        state.error
          ? React.createElement('div', { className: 'dsh-pause-guide-error', role: 'alert' }, state.error)
          : null))
    }

    return {
      inject: ['slots', 'remote', 'remote:commands', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'pause-guide: dictionaries')
        const t = ctx.locale.bind(NS)
        const store = createStore()
        const buttonRef = { current: null }

        const runCommand = async (sessionId, line) => {
          const result = await ctx.remote.commands.execute(sessionId, line, [])
          if (!result) throw new Error(t('error.noResult'))
          if (!result.ok) {
            throw new Error(result.error?.message || result.error?.code || t('error.commandFailed'))
          }
          if (result.value === undefined || result.value === null) throw new Error(t('error.unavailable'))
          const commandResult = result.value.result
          if (!commandResult) throw new Error(t('error.noResult'))
          if (commandResult.kind === 'error') throw new Error(commandResult.text || t('error.commandFailed'))
          return commandResult.text || ''
        }

        const errorText = (error) => error instanceof Error ? error.message : String(error)

        const actions = {
          setDraft(sessionId, draft) {
            const previous = store.get(sessionId)
            store.patch(sessionId, { draft, error: previous.error ? null : previous.error })
          },
          toggle(sessionId) {
            const state = store.get(sessionId)
            if (state.busy !== null) return
            if (state.open) {
              store.patch(sessionId, { open: false, error: null, paused: false })
            }
            else {
              store.patch(sessionId, { open: true, error: null, paused: false })
            }
          },
          close(sessionId) {
            if (store.get(sessionId).busy !== null) return
            store.patch(sessionId, { open: false, error: null, paused: false })
          },
          clearPaused(sessionId) {
            if (!store.get(sessionId).paused) return
            store.patch(sessionId, { paused: false })
          },
          async pause(sessionId) {
            if (store.get(sessionId).busy !== null) return
            store.patch(sessionId, { open: true, busy: 'pausing', error: null, paused: false })
            try {
              await runCommand(sessionId, '/guide pause')
              store.patch(sessionId, { busy: null, paused: true })
            }
            catch (error) {
              store.patch(sessionId, { busy: null, error: `${t('error.pause')}: ${errorText(error)}` })
            }
          },
          async submit(sessionId) {
            const state = store.get(sessionId)
            if (state.busy !== null) return
            const text = state.draft.trim()
            if (text.length > MAX_GUIDE_CHARS) {
              store.patch(sessionId, { error: t('error.tooLong') })
              return
            }
            store.patch(sessionId, { busy: 'resuming', error: null })
            try {
              await runCommand(sessionId, `/guide resume b64:${encodeBase64(text)}`)
              store.patch(sessionId, { open: false, draft: '', busy: null, error: null, paused: false })
            }
            catch (error) {
              store.patch(sessionId, { busy: null, error: `${t('error.resume')}: ${errorText(error)}` })
            }
          },
        }

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'pause-guide',
          order: 30,
          locale: NS,
          inject: () => ({ store, actions, buttonRef }),
        }, GuideButton))

        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'pause-guide',
          order: 5,
          locale: NS,
          inject: () => ({ store, actions, buttonRef }),
        }, GuidePanel))
      },
    }
  },
})
