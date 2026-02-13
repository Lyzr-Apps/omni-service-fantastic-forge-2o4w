'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { callAIAgent, extractText } from '@/lib/aiAgent'
import parseLLMJson from '@/lib/jsonParser'
import { cn } from '@/lib/utils'
import { KnowledgeBaseUpload } from '@/components/KnowledgeBaseUpload'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Spinner } from '@/components/ui/spinner'

import { HiOutlineChatBubbleLeftRight, HiOutlinePhone, HiOutlineClock, HiOutlineMagnifyingGlass, HiOutlineBookOpen, HiOutlineTicket, HiOutlineChevronDown, HiOutlineMicrophone, HiOutlineSpeakerXMark, HiOutlineSpeakerWave, HiOutlineSignal, HiOutlineArrowPath, HiOutlineInformationCircle, HiOutlineDocumentText, HiOutlineShieldCheck } from 'react-icons/hi2'
import { FiHeadphones, FiSend, FiPhoneCall, FiPhoneOff } from 'react-icons/fi'

// ── Constants ──
const AGENT_ID = '698f199c13222a950f3299e4'
const RAG_ID = '698f197e869797813b07eb19'

// ── Types ──
interface ChatMessage {
  id: string
  role: 'user' | 'agent'
  text: string
  timestamp: string
  ticketCreated?: boolean
  ticketId?: string
  ticketSummary?: string
  sourcesUsed?: string[]
}

interface ConversationEntry {
  id: string
  date: string
  channel: 'chat' | 'voice'
  summary: string
  resolved: boolean
  messageCount: number
}

interface VoiceTranscriptEntry {
  role: string
  text: string
}

// ── Sample Data ──
const SAMPLE_MESSAGES: ChatMessage[] = [
  {
    id: 's1',
    role: 'user',
    text: 'I need to track my order #ORD-2847.',
    timestamp: '10:32 AM',
  },
  {
    id: 's2',
    role: 'agent',
    text: 'I found your order #ORD-2847. It was shipped on February 10th via Express Delivery and is currently **in transit**. The estimated delivery date is **February 14th**. You can track it using the carrier reference TRK-98234.',
    timestamp: '10:32 AM',
    sourcesUsed: ['order_tracking_kb', 'shipping_policies'],
  },
  {
    id: 's3',
    role: 'user',
    text: 'The delivery is taking too long. I want to file a complaint.',
    timestamp: '10:35 AM',
  },
  {
    id: 's4',
    role: 'agent',
    text: 'I understand your frustration with the delivery timeline. I have created a support ticket for your complaint and escalated it to our logistics team. A representative will reach out to you within 24 hours with an update.',
    timestamp: '10:35 AM',
    ticketCreated: true,
    ticketId: 'TKT-19482',
    ticketSummary: 'Delivery delay complaint for order #ORD-2847 - Express shipping taking longer than estimated.',
    sourcesUsed: ['complaint_procedures', 'escalation_policy'],
  },
]

const SAMPLE_HISTORY: ConversationEntry[] = [
  { id: 'h1', date: '2026-02-13', channel: 'chat', summary: 'Order tracking and delivery complaint', resolved: true, messageCount: 4 },
  { id: 'h2', date: '2026-02-12', channel: 'voice', summary: 'Product return inquiry for damaged item', resolved: true, messageCount: 0 },
  { id: 'h3', date: '2026-02-10', channel: 'chat', summary: 'Account password reset assistance', resolved: true, messageCount: 6 },
  { id: 'h4', date: '2026-02-08', channel: 'chat', summary: 'Billing discrepancy on monthly invoice', resolved: false, messageCount: 3 },
  { id: 'h5', date: '2026-02-05', channel: 'voice', summary: 'Subscription upgrade consultation', resolved: true, messageCount: 0 },
]

// ── Helpers ──
function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-1.5">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return <h4 key={i} className="font-semibold text-sm mt-2 mb-1">{line.slice(4)}</h4>
        if (line.startsWith('## '))
          return <h3 key={i} className="font-semibold text-base mt-2 mb-1">{line.slice(3)}</h3>
        if (line.startsWith('# '))
          return <h2 key={i} className="font-bold text-lg mt-3 mb-1">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* '))
          return <li key={i} className="ml-4 list-disc text-sm leading-relaxed">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line))
          return <li key={i} className="ml-4 list-decimal text-sm leading-relaxed">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm leading-relaxed">{formatInline(line)}</p>
      })}
    </div>
  )
}

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part
  )
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 11)
}

function getCurrentTime(): string {
  const now = new Date()
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// ── Quick Actions ──
const QUICK_ACTIONS = [
  { label: 'Track my order', icon: HiOutlineArrowPath },
  { label: 'Return policy', icon: HiOutlineDocumentText },
  { label: 'Billing question', icon: HiOutlineTicket },
  { label: 'Contact human agent', icon: FiHeadphones },
]

// ── Sub-components ──

function TicketCard({ ticketId, ticketSummary }: { ticketId: string; ticketSummary: string }) {
  return (
    <div className="mt-2 rounded-xl border border-white/[0.18] bg-white/60 backdrop-blur-[16px] p-3 shadow-md">
      <div className="flex items-center gap-2 mb-1.5">
        <HiOutlineTicket className="w-4 h-4 text-primary" />
        <span className="text-xs font-semibold text-primary">Support Ticket Created</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[11px] font-mono bg-primary/10 text-primary border-primary/20">{ticketId}</Badge>
        </div>
        {ticketSummary && (
          <p className="text-xs text-muted-foreground leading-relaxed">{ticketSummary}</p>
        )}
        <p className="text-[11px] text-muted-foreground">Expected response within 24 hours</p>
      </div>
    </div>
  )
}

function SourcesBadges({ sources }: { sources: string[] }) {
  if (!Array.isArray(sources) || sources.length === 0) return null
  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      <span className="text-[10px] text-muted-foreground mr-0.5">Sources:</span>
      {sources.map((src, i) => (
        <Badge key={i} variant="secondary" className="text-[10px] px-1.5 py-0 h-4 bg-secondary/60">{src}</Badge>
      ))}
    </div>
  )
}

function VoicePulse({ isActive, isThinking }: { isActive: boolean; isThinking: boolean }) {
  return (
    <div className="relative flex items-center justify-center w-40 h-40">
      {isActive && (
        <>
          <div className={cn("absolute inset-0 rounded-full bg-primary/10", isActive && "animate-ping")} style={{ animationDuration: '2s' }} />
          <div className={cn("absolute inset-4 rounded-full bg-primary/15", isActive && "animate-ping")} style={{ animationDuration: '2.5s', animationDelay: '0.3s' }} />
          <div className={cn("absolute inset-8 rounded-full bg-primary/20", isActive && "animate-ping")} style={{ animationDuration: '3s', animationDelay: '0.6s' }} />
        </>
      )}
      <div className={cn("relative z-10 w-20 h-20 rounded-full flex items-center justify-center shadow-lg", isActive ? "bg-primary shadow-primary/25" : "bg-muted")}>
        {isThinking ? (
          <Spinner className="w-8 h-8 text-primary-foreground" />
        ) : (
          <HiOutlineMicrophone className={cn("w-8 h-8", isActive ? "text-primary-foreground" : "text-muted-foreground")} />
        )}
      </div>
    </div>
  )
}

function HistoryCard({ entry }: { entry: ConversationEntry }) {
  return (
    <div className="p-3 rounded-xl border border-white/[0.18] bg-white/50 backdrop-blur-[8px] hover:bg-white/70 transition-all duration-200">
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-2">
          {entry.channel === 'chat' ? (
            <HiOutlineChatBubbleLeftRight className="w-3.5 h-3.5 text-primary" />
          ) : (
            <HiOutlinePhone className="w-3.5 h-3.5 text-primary" />
          )}
          <span className="text-xs text-muted-foreground">{entry.date}</span>
        </div>
        <Badge variant={entry.resolved ? 'default' : 'secondary'} className={cn("text-[10px] h-5", entry.resolved ? "bg-primary/15 text-primary border-primary/20" : "bg-destructive/10 text-destructive border-destructive/20")}>
          {entry.resolved ? 'Resolved' : 'Open'}
        </Badge>
      </div>
      <p className="text-sm font-medium leading-snug">{entry.summary}</p>
      {entry.messageCount > 0 && (
        <p className="text-[11px] text-muted-foreground mt-1">{entry.messageCount} messages</p>
      )}
    </div>
  )
}

// ── Main Page ──
export default function Page() {
  // Mode
  const [activeChannel, setActiveChannel] = useState<'chat' | 'voice'>('chat')
  const [showSampleData, setShowSampleData] = useState(false)

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputValue, setInputValue] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Voice state
  const [isCallActive, setIsCallActive] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const isMutedRef = useRef(false)
  const [callDuration, setCallDuration] = useState(0)
  const [voiceTranscript, setVoiceTranscript] = useState<VoiceTranscriptEntry[]>([])
  const [isConnecting, setIsConnecting] = useState(false)
  const [isThinking, setIsThinking] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const nextPlayTimeRef = useRef(0)
  const callTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null)

  // History state
  const [conversationHistory, setConversationHistory] = useState<ConversationEntry[]>([])
  const [historySearch, setHistorySearch] = useState('')

  // KB state
  const [kbOpen, setKbOpen] = useState(false)

  // Session
  const [sessionId] = useState(() => generateId())

  // Sync muted ref
  useEffect(() => {
    isMutedRef.current = isMuted
  }, [isMuted])

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Sample data toggle
  useEffect(() => {
    if (showSampleData) {
      setMessages(SAMPLE_MESSAGES)
      setConversationHistory(SAMPLE_HISTORY)
    } else {
      setMessages([])
      setConversationHistory([])
    }
  }, [showSampleData])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      endVoiceCall()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Chat handler ──
  const sendMessage = useCallback(async (text: string) => {
    if (!text.trim() || isSending) return

    const userMsg: ChatMessage = {
      id: generateId(),
      role: 'user',
      text: text.trim(),
      timestamp: getCurrentTime(),
    }
    setMessages(prev => [...prev, userMsg])
    setInputValue('')
    setIsSending(true)
    setActiveAgentId(AGENT_ID)

    try {
      const result = await callAIAgent(text.trim(), AGENT_ID, {
        user_id: 'user_1',
        session_id: sessionId,
      })

      let agentText = 'I apologize, I could not process your request. Please try again.'
      let ticketCreated = false
      let ticketId = ''
      let ticketSummary = ''
      let sourcesUsed: string[] = []

      if (result.success && result.response) {
        const parsed = parseLLMJson(result.response)

        agentText =
          parsed?.message ??
          parsed?.result?.message ??
          extractText(result.response) ??
          agentText

        ticketCreated = parsed?.ticket_created ?? parsed?.result?.ticket_created ?? false
        ticketId = parsed?.ticket_id ?? parsed?.result?.ticket_id ?? ''
        ticketSummary = parsed?.ticket_summary ?? parsed?.result?.ticket_summary ?? ''

        const rawSources = parsed?.sources_used ?? parsed?.result?.sources_used
        sourcesUsed = Array.isArray(rawSources) ? rawSources : []
      } else {
        agentText = result?.error ?? agentText
      }

      const agentMsg: ChatMessage = {
        id: generateId(),
        role: 'agent',
        text: agentText,
        timestamp: getCurrentTime(),
        ticketCreated,
        ticketId,
        ticketSummary,
        sourcesUsed,
      }
      setMessages(prev => [...prev, agentMsg])
    } catch {
      const errorMsg: ChatMessage = {
        id: generateId(),
        role: 'agent',
        text: 'Something went wrong. Please try again.',
        timestamp: getCurrentTime(),
      }
      setMessages(prev => [...prev, errorMsg])
    } finally {
      setIsSending(false)
      setActiveAgentId(null)
    }
  }, [isSending, sessionId])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage(inputValue)
    }
  }

  // ── Voice handler ──
  const startVoiceCall = useCallback(async () => {
    setIsConnecting(true)
    setVoiceTranscript([])
    setCallDuration(0)

    try {
      const res = await fetch('https://voice-sip.studio.lyzr.ai/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: AGENT_ID }),
      })
      const data = await res.json()
      const wsUrl = data.wsUrl
      const sampleRate = data.audioConfig?.sampleRate || 24000

      const audioContext = new AudioContext({ sampleRate })
      audioContextRef.current = audioContext

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: { ideal: sampleRate }, channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
      mediaStreamRef.current = stream

      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        setIsCallActive(true)
        setIsConnecting(false)
        setActiveAgentId(AGENT_ID)

        const source = audioContext.createMediaStreamSource(stream)
        sourceNodeRef.current = source
        const processor = audioContext.createScriptProcessor(4096, 1, 1)
        processorRef.current = processor

        const silentGain = audioContext.createGain()
        silentGain.gain.value = 0
        silentGain.connect(audioContext.destination)

        processor.onaudioprocess = (e) => {
          if (isMutedRef.current) return
          if (ws.readyState !== WebSocket.OPEN) return
          const inputData = e.inputBuffer.getChannelData(0)
          const pcm16 = new Int16Array(inputData.length)
          for (let i = 0; i < inputData.length; i++) {
            pcm16[i] = Math.max(-32768, Math.min(32767, Math.round(inputData[i] * 32767)))
          }
          const bytes = new Uint8Array(pcm16.buffer)
          let binary = ''
          const chunkSize = 8192
          for (let i = 0; i < bytes.length; i += chunkSize) {
            const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
            binary += String.fromCharCode.apply(null, Array.from(slice))
          }
          const base64 = btoa(binary)
          ws.send(JSON.stringify({ type: 'audio', audio: base64, sampleRate }))
        }

        source.connect(processor)
        processor.connect(silentGain)

        callTimerRef.current = setInterval(() => {
          setCallDuration(prev => prev + 1)
        }, 1000)
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)

          if (msg.type === 'audio' && msg.audio) {
            const binaryString = atob(msg.audio)
            const bytes = new Uint8Array(binaryString.length)
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i)
            }
            const pcm16 = new Int16Array(bytes.buffer)
            const float32 = new Float32Array(pcm16.length)
            for (let i = 0; i < pcm16.length; i++) {
              float32[i] = pcm16[i] / 32768
            }

            const buffer = audioContext.createBuffer(1, float32.length, sampleRate)
            buffer.getChannelData(0).set(float32)
            const srcNode = audioContext.createBufferSource()
            srcNode.buffer = buffer
            srcNode.connect(audioContext.destination)

            const now = audioContext.currentTime
            const startTime = Math.max(now, nextPlayTimeRef.current)
            srcNode.start(startTime)
            nextPlayTimeRef.current = startTime + buffer.duration
          }

          if (msg.type === 'transcript') {
            setVoiceTranscript(prev => [...prev, {
              role: msg.role || 'agent',
              text: msg.text || msg.transcript || '',
            }])
          }

          if (msg.type === 'thinking') {
            setIsThinking(true)
          }

          if (msg.type === 'clear') {
            setIsThinking(false)
          }

          if (msg.type === 'error') {
            console.error('Voice error:', msg)
          }
        } catch {
          // Non-JSON message, ignore
        }
      }

      ws.onerror = () => {
        setIsConnecting(false)
        endVoiceCall()
      }

      ws.onclose = () => {
        endVoiceCall()
      }
    } catch (err) {
      console.error('Voice call error:', err)
      setIsConnecting(false)
    }
  }, [])

  const endVoiceCall = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop())
      mediaStreamRef.current = null
    }
    if (processorRef.current) {
      processorRef.current.disconnect()
      processorRef.current = null
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect()
      sourceNodeRef.current = null
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {})
      audioContextRef.current = null
    }
    if (callTimerRef.current) {
      clearInterval(callTimerRef.current)
      callTimerRef.current = null
    }
    nextPlayTimeRef.current = 0
    setIsCallActive(false)
    setIsConnecting(false)
    setCallDuration(0)
    setIsThinking(false)
    setActiveAgentId(null)
  }, [])

  // Filter history
  const filteredHistory = conversationHistory.filter(entry =>
    entry.summary.toLowerCase().includes(historySearch.toLowerCase())
  )

  // ── Render ──
  return (
    <TooltipProvider>
      <div className="min-h-screen w-full" style={{ background: 'linear-gradient(135deg, hsl(160 40% 94%) 0%, hsl(180 35% 93%) 30%, hsl(160 35% 95%) 60%, hsl(140 40% 94%) 100%)' }}>
        <div className="max-w-4xl mx-auto flex flex-col h-screen p-3 md:p-4">

          {/* ── Header ── */}
          <header className="rounded-2xl border border-white/[0.18] bg-white/75 backdrop-blur-[16px] shadow-md px-4 py-3 mb-3 flex-shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-md shadow-primary/20">
                  <FiHeadphones className="w-5 h-5 text-primary-foreground" />
                </div>
                <div>
                  <h1 className="text-lg font-bold tracking-tight text-foreground leading-tight">Customer Service Hub</h1>
                  <div className="flex items-center gap-1.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-[11px] text-muted-foreground">Online</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* Sample Data Toggle */}
                <div className="flex items-center gap-1.5 mr-1">
                  <span className="text-[11px] text-muted-foreground hidden sm:inline">Sample Data</span>
                  <Switch checked={showSampleData} onCheckedChange={setShowSampleData} />
                </div>

                {/* Channel Toggle */}
                <div className="flex rounded-xl border border-white/[0.18] bg-white/50 p-0.5">
                  <button onClick={() => setActiveChannel('chat')} className={cn("flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200", activeChannel === 'chat' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                    <HiOutlineChatBubbleLeftRight className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Chat</span>
                  </button>
                  <button onClick={() => setActiveChannel('voice')} className={cn("flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200", activeChannel === 'voice' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                    <HiOutlinePhone className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Voice</span>
                  </button>
                </div>

                {/* History Sheet */}
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-lg">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <HiOutlineClock className="w-4 h-4" />
                        </TooltipTrigger>
                        <TooltipContent>Conversation History</TooltipContent>
                      </Tooltip>
                    </Button>
                  </SheetTrigger>
                  <SheetContent className="w-[340px] sm:w-[400px] bg-white/90 backdrop-blur-[16px]">
                    <SheetHeader>
                      <SheetTitle className="flex items-center gap-2">
                        <HiOutlineClock className="w-5 h-5 text-primary" />
                        Conversation History
                      </SheetTitle>
                    </SheetHeader>
                    <div className="mt-4 space-y-3">
                      <div className="relative">
                        <HiOutlineMagnifyingGlass className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
                        <Input placeholder="Search conversations..." value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} className="pl-8 h-9 text-sm bg-white/60 border-white/[0.18]" />
                      </div>
                      <ScrollArea className="h-[calc(100vh-200px)]">
                        <div className="space-y-2 pr-2">
                          {filteredHistory.length > 0 ? (
                            filteredHistory.map(entry => (
                              <HistoryCard key={entry.id} entry={entry} />
                            ))
                          ) : (
                            <div className="text-center py-8">
                              <HiOutlineClock className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
                              <p className="text-sm text-muted-foreground">No conversations found</p>
                            </div>
                          )}
                        </div>
                      </ScrollArea>
                    </div>
                  </SheetContent>
                </Sheet>

                {/* KB Upload Sheet */}
                <Sheet open={kbOpen} onOpenChange={setKbOpen}>
                  <SheetTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-lg">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <HiOutlineBookOpen className="w-4 h-4" />
                        </TooltipTrigger>
                        <TooltipContent>Knowledge Base</TooltipContent>
                      </Tooltip>
                    </Button>
                  </SheetTrigger>
                  <SheetContent className="w-[340px] sm:w-[400px] bg-white/90 backdrop-blur-[16px]">
                    <SheetHeader>
                      <SheetTitle className="flex items-center gap-2">
                        <HiOutlineBookOpen className="w-5 h-5 text-primary" />
                        Knowledge Base
                      </SheetTitle>
                    </SheetHeader>
                    <div className="mt-4">
                      <p className="text-sm text-muted-foreground mb-4">Upload documents to enhance the agent's knowledge.</p>
                      <KnowledgeBaseUpload ragId={RAG_ID} />
                    </div>
                  </SheetContent>
                </Sheet>
              </div>
            </div>
          </header>

          {/* ── Main Content ── */}
          <main className="flex-1 min-h-0 rounded-2xl border border-white/[0.18] bg-white/75 backdrop-blur-[16px] shadow-md flex flex-col overflow-hidden">
            {activeChannel === 'chat' ? (
              /* ── Chat Mode ── */
              <>
                <ScrollArea className="flex-1 px-4 py-3">
                  <div className="space-y-4 pb-2">
                    {messages.length === 0 ? (
                      /* Welcome state */
                      <div className="flex flex-col items-center justify-center py-12">
                        <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
                          <HiOutlineChatBubbleLeftRight className="w-8 h-8 text-primary" />
                        </div>
                        <h2 className="text-lg font-bold text-foreground mb-1">Welcome to Customer Support</h2>
                        <p className="text-sm text-muted-foreground text-center max-w-sm mb-6">How can we help you today? Ask a question or choose a quick action below.</p>

                        <div className="grid grid-cols-2 gap-2 w-full max-w-sm">
                          {QUICK_ACTIONS.map((action) => (
                            <button key={action.label} onClick={() => sendMessage(action.label)} className="flex items-center gap-2 p-3 rounded-xl border border-white/[0.18] bg-white/50 hover:bg-white/80 transition-all duration-200 text-left group">
                              <action.icon className="w-4 h-4 text-primary flex-shrink-0" />
                              <span className="text-xs font-medium text-foreground group-hover:text-primary transition-colors">{action.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      /* Messages */
                      messages.map((msg) => (
                        <div key={msg.id} className={cn("flex gap-2.5", msg.role === 'user' ? 'justify-end' : 'justify-start')}>
                          {msg.role === 'agent' && (
                            <Avatar className="w-7 h-7 flex-shrink-0 mt-0.5">
                              <AvatarFallback className="bg-primary text-primary-foreground text-[10px] font-bold">CS</AvatarFallback>
                            </Avatar>
                          )}
                          <div className={cn("max-w-[75%] space-y-0.5", msg.role === 'user' ? 'items-end' : 'items-start')}>
                            <div className={cn("rounded-2xl px-3.5 py-2.5 shadow-sm", msg.role === 'user' ? "bg-primary text-primary-foreground rounded-br-md" : "bg-white/80 border border-white/[0.18] text-foreground rounded-bl-md")}>
                              {msg.role === 'agent' ? renderMarkdown(msg.text) : (
                                <p className="text-sm leading-relaxed">{msg.text}</p>
                              )}
                            </div>
                            <div className={cn("flex items-center gap-1.5 px-1", msg.role === 'user' ? "justify-end" : "justify-start")}>
                              <span className="text-[10px] text-muted-foreground">{msg.timestamp}</span>
                            </div>
                            {msg.ticketCreated && msg.ticketId && (
                              <TicketCard ticketId={msg.ticketId} ticketSummary={msg.ticketSummary ?? ''} />
                            )}
                            <SourcesBadges sources={msg.sourcesUsed ?? []} />
                          </div>
                          {msg.role === 'user' && (
                            <Avatar className="w-7 h-7 flex-shrink-0 mt-0.5">
                              <AvatarFallback className="bg-secondary text-secondary-foreground text-[10px] font-bold">U</AvatarFallback>
                            </Avatar>
                          )}
                        </div>
                      ))
                    )}
                    {isSending && (
                      <div className="flex gap-2.5 justify-start">
                        <Avatar className="w-7 h-7 flex-shrink-0">
                          <AvatarFallback className="bg-primary text-primary-foreground text-[10px] font-bold">CS</AvatarFallback>
                        </Avatar>
                        <div className="rounded-2xl rounded-bl-md px-4 py-3 bg-white/80 border border-white/[0.18]">
                          <div className="flex items-center gap-2">
                            <Spinner className="w-3.5 h-3.5 text-primary" />
                            <span className="text-xs text-muted-foreground">Typing...</span>
                          </div>
                        </div>
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>
                </ScrollArea>

                {/* Quick actions bar when there are messages */}
                {messages.length > 0 && (
                  <div className="px-4 py-1.5 border-t border-white/[0.12] flex-shrink-0">
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                      {QUICK_ACTIONS.map((action) => (
                        <button key={action.label} onClick={() => sendMessage(action.label)} className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-muted-foreground bg-white/40 hover:bg-white/70 border border-white/[0.15] transition-all duration-200 hover:text-primary">
                          <action.icon className="w-3 h-3" />
                          {action.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Input area */}
                <div className="p-3 border-t border-white/[0.12] flex-shrink-0">
                  <div className="flex gap-2">
                    <Input placeholder="Type your question..." value={inputValue} onChange={(e) => setInputValue(e.target.value)} onKeyDown={handleKeyDown} disabled={isSending} className="flex-1 bg-white/60 border-white/[0.18] rounded-xl h-10 text-sm placeholder:text-muted-foreground/60" />
                    <Button onClick={() => sendMessage(inputValue)} disabled={!inputValue.trim() || isSending} className="h-10 w-10 rounded-xl bg-primary hover:bg-primary/90 shadow-md shadow-primary/20 p-0 flex-shrink-0">
                      {isSending ? <Spinner className="w-4 h-4 text-primary-foreground" /> : <FiSend className="w-4 h-4 text-primary-foreground" />}
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              /* ── Voice Mode ── */
              <div className="flex-1 flex flex-col items-center justify-center px-4 py-6">
                {!isCallActive && !isConnecting ? (
                  /* Not connected */
                  <div className="flex flex-col items-center text-center">
                    <div className="mb-6">
                      <VoicePulse isActive={false} isThinking={false} />
                    </div>
                    <h2 className="text-lg font-bold text-foreground mb-1">Voice Support</h2>
                    <p className="text-sm text-muted-foreground max-w-xs mb-6">Speak directly with our AI agent for real-time assistance.</p>
                    <Button onClick={startVoiceCall} className="h-12 px-8 rounded-xl bg-primary hover:bg-primary/90 shadow-lg shadow-primary/25 text-sm font-semibold gap-2">
                      <FiPhoneCall className="w-4 h-4" />
                      Start Voice Call
                    </Button>

                    {/* Previous transcript */}
                    {voiceTranscript.length > 0 && (
                      <div className="mt-6 w-full max-w-sm">
                        <Separator className="mb-3" />
                        <p className="text-xs font-medium text-muted-foreground mb-2">Previous Call Transcript</p>
                        <ScrollArea className="h-40">
                          <div className="space-y-2 pr-2">
                            {voiceTranscript.map((entry, i) => (
                              <div key={i} className={cn("text-xs px-2.5 py-1.5 rounded-lg", entry.role === 'user' ? "bg-primary/10 text-primary ml-4" : "bg-white/60 border border-white/[0.18] mr-4")}>
                                <span className="font-semibold capitalize">{entry.role}: </span>
                                {entry.text}
                              </div>
                            ))}
                          </div>
                        </ScrollArea>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Active or connecting */
                  <div className="flex flex-col items-center text-center w-full max-w-sm">
                    <div className="mb-4">
                      <VoicePulse isActive={isCallActive} isThinking={isThinking} />
                    </div>

                    {isConnecting ? (
                      <div className="flex items-center gap-2 mb-4">
                        <Spinner className="w-4 h-4 text-primary" />
                        <span className="text-sm text-muted-foreground">Connecting...</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 mb-1">
                          <HiOutlineSignal className="w-4 h-4 text-emerald-500" />
                          <span className="text-sm font-semibold text-foreground">Connected</span>
                        </div>
                        <p className="text-2xl font-bold font-mono text-foreground mb-1 tracking-wider">{formatTime(callDuration)}</p>
                        {isThinking && (
                          <div className="flex items-center gap-1.5 mb-2">
                            <Spinner className="w-3 h-3 text-primary" />
                            <span className="text-xs text-muted-foreground">Agent is thinking...</span>
                          </div>
                        )}
                      </>
                    )}

                    {/* Transcript */}
                    {voiceTranscript.length > 0 && isCallActive && (
                      <div className="w-full mt-3 mb-4">
                        <ScrollArea className="h-32 rounded-xl border border-white/[0.18] bg-white/40 backdrop-blur-[8px]">
                          <div className="space-y-1.5 p-3">
                            {voiceTranscript.map((entry, i) => (
                              <div key={i} className={cn("text-xs px-2.5 py-1.5 rounded-lg", entry.role === 'user' ? "bg-primary/10 text-primary ml-4 text-right" : "bg-white/60 border border-white/[0.18] mr-4")}>
                                <span className="font-semibold capitalize">{entry.role}: </span>
                                {entry.text}
                              </div>
                            ))}
                          </div>
                        </ScrollArea>
                      </div>
                    )}

                    {/* Controls */}
                    {isCallActive && (
                      <div className="flex items-center gap-4 mt-2">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button onClick={() => setIsMuted(!isMuted)} className={cn("w-12 h-12 rounded-full flex items-center justify-center transition-all duration-200 shadow-md", isMuted ? "bg-destructive/15 text-destructive border border-destructive/20" : "bg-white/60 text-foreground border border-white/[0.18] hover:bg-white/80")}>
                              {isMuted ? <HiOutlineSpeakerXMark className="w-5 h-5" /> : <HiOutlineSpeakerWave className="w-5 h-5" />}
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>{isMuted ? 'Unmute' : 'Mute'}</TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button onClick={endVoiceCall} className="w-14 h-14 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow-lg shadow-destructive/25 hover:bg-destructive/90 transition-all duration-200">
                              <FiPhoneOff className="w-6 h-6" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>End Call</TooltipContent>
                        </Tooltip>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </main>

          {/* ── Agent Info Footer ── */}
          <footer className="rounded-2xl border border-white/[0.18] bg-white/60 backdrop-blur-[16px] shadow-sm px-4 py-2.5 mt-3 flex-shrink-0">
            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full group">
                <div className="flex items-center gap-2">
                  <HiOutlineInformationCircle className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="text-[11px] font-medium text-muted-foreground">Powered by AI Agent</span>
                  <div className={cn("w-1.5 h-1.5 rounded-full transition-colors", activeAgentId ? "bg-amber-400 animate-pulse" : "bg-emerald-500")} />
                </div>
                <HiOutlineChevronDown className="w-3.5 h-3.5 text-muted-foreground group-data-[state=open]:rotate-180 transition-transform" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="pt-2 mt-2 border-t border-white/[0.12]">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
                        <HiOutlineShieldCheck className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-foreground">Customer Service Agent</p>
                        <p className="text-[10px] text-muted-foreground">Chat + Voice | KB-powered responses | Ticket creation</p>
                      </div>
                    </div>
                    <Badge variant="outline" className={cn("ml-auto text-[10px] h-5", activeAgentId ? "bg-amber-50 text-amber-600 border-amber-200" : "bg-primary/5 text-primary border-primary/20")}>
                      {activeAgentId ? 'Processing' : 'Ready'}
                    </Badge>
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </footer>

        </div>
      </div>
    </TooltipProvider>
  )
}
