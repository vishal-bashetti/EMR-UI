import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useInbox, useSentMessages, useSendMessage, useMarkMessageRead } from '../hooks/useMessages'
import { useMe, useUsers } from '../hooks/useUsers'
import { Icons } from '../components/Icons'
import { Empty, Loading, LoadError, PageHead, SearchBox, Sheet } from '../components/ui'
import { cn } from '../utils/cn'
import { fmtDate, fmtDay, fmtShortDate, fmtTime, personName, plural, utc } from '../utils/format'
import { localDate } from '../utils/workflow'
import type { Message, User } from '../types'

const dayOf = (message: Message) => localDate(new Date(utc(message.created_at)))
const dayName = (day: string) => day === localDate() ? 'Today' : day.slice(0, 4) === localDate().slice(0, 4) ? fmtDay(day) : fmtDate(day)
const staffName = (user: User | undefined, id: number) =>
  user ? `${user.role?.name?.toLowerCase().includes('doctor') ? 'Dr. ' : ''}${personName(user.username)}` : `Staff member ${id}`

export default function MessagesPage() {
  const { data: me, isError: isMeMissing, refetch: reloadMe } = useMe()
  const inbox = useInbox()
  const sent = useSentMessages()
  const users = useUsers()
  const sendMessage = useSendMessage()
  const { mutate: markRead } = useMarkMessageRead()
  const queryClient = useQueryClient()

  const [openId, setOpenId] = useState<number | null>(null)
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [search, setSearch] = useState('')
  const [notSent, setNotSent] = useState<number | null>(null)
  const thread = useRef<HTMLDivElement>(null)
  /** Whose messages are on the screen, and whether the last one is in view. */
  const reading = useRef<{ id: number | null; atEnd: boolean }>({ id: null, atEnd: true })
  const marked = useRef(new Set<number>())

  const conversations = useMemo(() => {
    if (!inbox.data || !sent.data || !me) return []
    const byPerson = new Map<number, Message[]>()
    for (const message of [...inbox.data, ...sent.data].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))) {
      const other = message.sender_id === me.id ? message.receiver_id : message.sender_id
      byPerson.set(other, [...(byPerson.get(other) ?? []), message])
    }
    return [...byPerson].map(([userId, messages]) => ({
      userId, messages, last: messages[messages.length - 1],
      unread: messages.filter(message => message.sender_id !== me.id && message.status === 'Unread').length,
    })).sort((a, b) => +new Date(b.last.created_at) - +new Date(a.last.created_at))
  }, [inbox.data, sent.data, me])

  const person = (id: number) => users.data?.find(user => user.id === id)
  const open = conversations.find(conversation => conversation.userId === openId)
  const messages = open?.messages
  const text = openId === null ? '' : drafts[openId] ?? ''

  // Down to the last message when a conversation opens or a new one comes in, but not under someone who is reading older ones.
  const last = messages?.at(-1)
  const lastId = last?.id
  const isLastMine = !!last && last.sender_id === me?.id
  useLayoutEffect(() => {
    if (thread.current && (reading.current.id !== openId || reading.current.atEnd || isLastMine)) thread.current.scrollTop = thread.current.scrollHeight
    reading.current = { id: openId, atEnd: reading.current.id !== openId || reading.current.atEnd || isLastMine }
  }, [openId, lastId, isLastMine])

  // Opening a conversation marks what they wrote as read, once per message.
  useEffect(() => {
    if (!me) return
    messages?.forEach(message => {
      if (message.sender_id === me.id || message.status !== 'Unread' || marked.current.has(message.id)) return
      marked.current.add(message.id)
      markRead(message.id)
    })
  }, [messages, markRead, me])

  const send = (event?: FormEvent) => {
    event?.preventDefault()
    if (openId === null || !text.trim() || sendMessage.isPending) return
    setNotSent(null)
    sendMessage.mutate({ receiver_id: openId, subject: 'Message', body: text.trim() }, {
      onSuccess: message => {
        // In the conversation at the moment it leaves the text box.
        queryClient.setQueryData<Message[]>(['messages', 'sent'], rows => rows && !rows.some(row => row.id === message.id) ? [...rows, message] : rows)
        setDrafts(current => current[openId] === text ? { ...current, [openId]: '' } : current)
      },
      onError: () => setNotSent(openId),
    })
  }

  const wanted = search.trim().toLowerCase()
  const matches = (user: User | undefined, id: number) => !wanted || `${user?.username ?? ''} ${staffName(user, id)}`.toLowerCase().includes(wanted)
  const shown = conversations.filter(conversation => matches(person(conversation.userId), conversation.userId))
  const others = users.data?.filter(user => user.id !== me?.id && user.is_active !== false && !conversations.some(conversation => conversation.userId === user.id) && matches(user, user.id)) ?? []
  const unread = conversations.reduce((total, conversation) => total + conversation.unread, 0)

  // The names too: otherwise "Staff member 5" turns into a name a moment later.
  const isLoading = inbox.isPending || sent.isPending || users.isPending || !me
  const isMissing = !inbox.data || !sent.data
  const isStale = inbox.isError || sent.isError
  const reload = () => { void inbox.refetch(); void sent.refetch(); if (!me) void reloadMe() }
  const rowClass = (id: number) => cn('flex w-full items-start gap-3 px-5 py-3 text-left focus-visible:-outline-offset-2 max-md:px-4', id === openId ? 'md:bg-pen-tint' : 'hover:bg-well')

  return (
    <div className="page flex h-full flex-col pb-5 max-md:pb-3">
      <div className={cn('flex-none', openId !== null && 'max-md:hidden')}>
        <PageHead title="Messages" sub={isLoading || isMissing ? ' ' : unread ? `${plural(unread, 'unread message')}` : 'No unread messages'} />
      </div>

      <Sheet label="Messages" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {(isMissing && isStale) || (!me && isMeMissing) ? <LoadError what="your messages" onRetry={reload} className="mt-5" />
          : isLoading ? <Loading shape="split" rows={6} label="Loading your messages…" />
          : (
            <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] divide-line md:grid-cols-[minmax(240px,320px)_minmax(0,1fr)] md:divide-x">
              <div className={cn('flex min-h-0 min-w-0 flex-col', openId !== null && 'max-md:hidden')}>
                <SearchBox value={search} onChange={setSearch} label="Find a person" className="m-3 flex-none" />
                <div className="min-h-0 flex-1 overflow-y-auto pb-3">
                  {isStale && <LoadError what="the latest messages" onRetry={reload} className="mx-3 mb-3" />}
                  {users.isError && <LoadError what="the names of the staff" onRetry={() => void users.refetch()} className="mx-3 mb-3" />}
                  <ul aria-label="Conversations">
                    {shown.map(({ userId, last, unread: count }) => (
                      <li key={userId}>
                        <button type="button" aria-current={userId === openId ? 'true' : undefined} onClick={() => setOpenId(userId)} className={rowClass(userId)}>
                          <span className="min-w-0 flex-1">
                            <span className={cn('block truncate', count ? 'font-bold' : 'font-medium')}>{staffName(person(userId), userId)}</span>
                            <span className={cn('block truncate text-sm', count ? 'font-semibold' : 'text-mute')}>{last.sender_id === me.id ? 'You: ' : ''}{last.body}</span>
                          </span>
                          <span className="grid flex-none justify-items-end gap-1 text-sm text-mute tabular-nums">
                            {dayOf(last) === localDate() ? fmtTime(utc(last.created_at)) : fmtShortDate(utc(last.created_at))}
                            {count > 0 && <span className="min-w-5 rounded-full bg-pen-fill px-1.5 text-center text-xs leading-5 font-semibold text-white">{count}<span className="sr-only"> unread</span></span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {others.length > 0 && (
                    <section aria-label="Start a new conversation">
                      <h2 className="px-5 pt-4 pb-1 text-sm font-medium text-mute max-md:px-4">{conversations.length ? 'Write to someone else' : 'Write to'}</h2>
                      <ul>
                        {others.map(user => (
                          <li key={user.id}>
                            <button type="button" aria-current={user.id === openId ? 'true' : undefined} onClick={() => { setOpenId(user.id); setSearch('') }} className={cn(rowClass(user.id), 'py-2')}>
                              <span className="min-w-0"><span className="block truncate">{staffName(user, user.id)}</span><span className="block truncate text-sm text-mute">{user.role?.name || 'Staff'}</span></span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {!shown.length && !others.length && users.isSuccess && <p className="px-5 py-3 text-mute max-md:px-4">{wanted ? 'No one matches that name.' : 'There is no one else to write to yet.'}</p>}
                </div>
              </div>

              {openId === null ? (
                <div className="grid place-items-center max-md:hidden"><Empty title="Choose a conversation" sub="Or pick a name on the left to write to someone new." /></div>
              ) : (
                <section aria-label={`Conversation with ${staffName(person(openId), openId)}`} className="flex min-h-0 min-w-0 flex-col">
                  <header className="flex flex-none items-center gap-2 border-b border-line px-5 py-3 max-md:px-2">
                    <button type="button" className="btn btn-quiet btn-icon md:hidden" aria-label="Back to all messages" onClick={() => setOpenId(null)}>{Icons.chevronLeft}</button>
                    <div className="min-w-0">
                      <h2 className="truncate">{staffName(person(openId), openId)}</h2>
                      {person(openId)?.role?.name && <p className="truncate text-sm text-mute">{person(openId)?.role?.name}</p>}
                    </div>
                  </header>

                  <div ref={thread} tabIndex={0} role="log" aria-label="Messages" onScroll={event => { const box = event.currentTarget; reading.current.atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60 }} className="min-h-0 flex-1 overflow-y-auto px-5 py-4 focus-visible:-outline-offset-2 max-md:px-4">
                    {messages?.map((message, index) => {
                      const isMine = message.sender_id === me.id
                      const isNewDay = index === 0 || dayOf(messages[index - 1]) !== dayOf(message)
                      const isSameSender = !isNewDay && messages[index - 1].sender_id === message.sender_id
                      return (
                        <div key={message.id}>
                          {isNewDay && <p className={cn('pb-1 text-center text-sm text-mute', index > 0 && 'pt-4')}>{dayName(dayOf(message))}</p>}
                          <div className={cn('flex', isMine && 'justify-end', isSameSender ? 'mt-1' : 'mt-3')}>
                            <div className={cn('max-w-[min(75%,60ch)] rounded-lg px-3.5 py-2', isMine ? 'bg-pen-tint' : 'bg-well')}>
                              <p className="break-words whitespace-pre-wrap"><span className="sr-only">{isMine ? 'You: ' : `${staffName(person(openId), openId)}: `}</span>{message.body}</p>
                              <p className="text-right text-xs text-mute tabular-nums">{fmtTime(utc(message.created_at))}</p>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                    {!messages?.length && <p className="py-6 text-center text-mute">No messages yet. Write the first one below.</p>}
                  </div>

                  <form onSubmit={send} className="flex-none border-t border-line px-5 py-3 max-md:px-3">
                    {notSent === openId && <p role="alert" className="field-error mt-0 mb-2">Not sent. Your text is still here, try again.</p>}
                    <div className="flex items-end gap-2">
                      {/* The key moves the cursor here when another person is opened. Not on a phone, where the keyboard would cover the messages. */}
                      <textarea key={openId} autoFocus={window.innerWidth >= 768} rows={1} className="input max-h-40 min-h-[38px] flex-1 resize-none max-md:min-h-11" aria-label={`Message to ${staffName(person(openId), openId)}`} placeholder="Write a message"
                        value={text} onChange={event => setDrafts(current => ({ ...current, [openId]: event.target.value }))}
                        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send() } }} />
                      <button type="submit" className="btn btn-primary" disabled={!text.trim() || sendMessage.isPending}>{Icons.send}{sendMessage.isPending ? 'Sending…' : 'Send'}</button>
                    </div>
                  </form>
                </section>
              )}
            </div>
          )}
      </Sheet>
    </div>
  )
}
