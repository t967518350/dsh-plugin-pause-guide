import { randomUUID } from 'node:crypto'

export const name = 'pause-guide'
export const inject = ['commands', 'agents']

const MAX_GUIDE_CHARS = 8000
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

function failure(text) {
  return { kind: 'error', text }
}

function createGuideMessage(text) {
  const content = text.length === 0
    ? '请从刚才中断的地方继续，保持已有进度，不要从头开始。'
    : `【暂停引导】请从刚才中断的地方继续，不要从头开始，并按以下引导调整后续工作：\n\n${text}`
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: content }],
    source: { kind: 'user' },
  })
}

function pause(agent) {
  if (!agent || typeof agent.cancel !== 'function') return failure('当前会话不可用。')
  if (agent.status !== 'running') {
    return { kind: 'success', text: '当前没有正在运行的步骤，可以直接填写引导。' }
  }
  try {
    agent.cancel({ kind: 'user' }, { keepInbox: true })
  } catch (error) {
    return failure(`暂停失败：${error instanceof Error ? error.message : String(error)}`)
  }
  return { kind: 'success', text: '已请求暂停当前步骤，正在停止并保留进度。' }
}

function decodePayload(payload) {
  if (!payload.startsWith('b64:')) return { text: payload }
  const encoded = payload.slice(4).replace(/\s+/g, '')
  if (!BASE64_PATTERN.test(encoded)) return { error: '引导数据格式无效，请重新打开面板后再试。' }
  try {
    return { text: Buffer.from(encoded, 'base64').toString('utf8') }
  } catch {
    return { error: '引导数据解码失败，请重新打开面板后再试。' }
  }
}

function resume(ctx, agent, text) {
  if (!agent) return failure('当前会话不可用。')
  if (ctx.agents.get(agent.id) !== agent) return failure('当前会话已经结束，无法继续。')
  if (agent.status === 'running') {
    return failure('当前仍在运行，请先暂停并等待当前步骤停止。')
  }
  if (text.length > MAX_GUIDE_CHARS) {
    return failure(`引导词过长，请控制在 ${MAX_GUIDE_CHARS} 字以内。`)
  }
  if (text.includes('\u0000')) return failure('引导词包含无效字符，请修改后再试。')

  const message = createGuideMessage(text)
  let detached = []
  try {
    // The loop drains pending steering messages before the next queued turn.
    // Move them behind the new guide so the guide is what the model sees next.
    const pendingSteering = agent.inbox.nextStep
    if (pendingSteering.length > 0) {
      detached = agent.inbox.splice('next-step', 0, pendingSteering.length, [])
    }
    agent.inbox.splice('next-turn', 0, 0, [message, ...detached])
    agent.wake()
  } catch (error) {
    if (detached.length > 0) {
      try {
        agent.inbox.splice('next-step', 0, 0, detached)
      } catch {
        // The session may have been disposed between the two mutations.
      }
    }
    return failure(`提交引导失败：${error instanceof Error ? error.message : String(error)}`)
  }
  return {
    kind: 'success',
    text: text.length === 0 ? '已继续执行。' : '已提交引导，正在从当前进度继续。',
  }
}

export function apply(ctx) {
  ctx.effect(() => ctx.commands.register({
    name: 'guide',
    description: '暂停当前运行，补充引导词后从当前进度继续。',
    input: {
      hint: 'pause | resume [引导词]',
      attachments: false,
    },
    handler(invocation) {
      if (invocation.signal?.aborted) return failure('操作已取消。')
      const raw = String(invocation.rawInput ?? '').trim()
      const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(raw)
      const verb = match ? match[1].toLowerCase() : ''
      const rest = match?.[2] ?? ''

      if (verb === 'pause') return pause(invocation.agent)
      if (verb === 'resume') {
        const decoded = decodePayload(rest.trim())
        if ('error' in decoded) return failure(decoded.error)
        return resume(ctx, invocation.agent, decoded.text)
      }
      return failure('用法：/guide pause 或 /guide resume [引导词]')
    },
  }), 'pause-guide: command')
}
