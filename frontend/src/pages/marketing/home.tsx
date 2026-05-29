// [fastify-proxy]: draft implementation v1
import { useRef, useState, useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useGSAP } from '@gsap/react';
import {
  ArrowRight,
  Check,
  Copy,
  FlaskConical,
  ShieldCheck,
  X,
  Cpu,
  Lock,
  Zap,
  RefreshCw,
  Search,
  Play,
  ShieldAlert,
  Network,
  Terminal,
  ExternalLink,
  Activity,
  CheckCircle2,
  Gauge,
  Layers,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import { STAGES } from '../../lab/stage-map';
import { announce } from '../../lib/announcer';
import { cn } from '../../lib/cn';
import { gsap, registerGsap } from '../../motion/gsap';
import { motion } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/useReducedMotion';
import { useDocumentTitle } from '../../app/layouts/root-layout';
import { Badge } from '../../components/ui/badge';

registerGsap();

const RUN_SNIPPET = `docker compose up --build

# 1. Acquire JWT token from gateway auth endpoint
TOKEN=$(curl -s -X POST http://localhost:8080/auth/login \\
  -H 'content-type: application/json' \\
  -d '{"sub":"u_demo","roles":["customer"]}' | jq -r .token)

# 2. Query reverse proxy with authentication
curl -s -H "authorization: Bearer $TOKEN" http://localhost:8080/users/1

# 3. Observe cache hit on subsequent request
curl -si -H "authorization: Bearer $TOKEN" http://localhost:8080/users/1 | grep -i x-cache`;

type SimulationScenario = 'normal' | 'cache' | 'sanitize' | 'ratelimit' | 'failover';

interface StageDetail {
  order: string;
  key: string;
  name: string;
  desc: string;
  whyCheap: string;
  failMode: 'Fail Open' | 'Fail Closed' | 'Pass-through' | 'Edge Terminate' | 'Fail Fast';
  statusCode: string;
  latencyUs: string;
}

const EXTENDED_STAGES: StageDetail[] = [
  {
    order: '01',
    key: 'context',
    name: 'Strip Untrusted Headers',
    desc: 'Removes client-forged x-user-id, x-internal-* and x-gateway-* before request touches logic.',
    whyCheap: 'Zero cryptographic cost; pure string lookup in header dictionary.',
    failMode: 'Pass-through',
    statusCode: '200',
    latencyUs: '< 10 µs',
  },
  {
    order: '02',
    key: 'shed',
    name: 'Load Shedding (under-pressure)',
    desc: 'Monitors event loop delay, heap size, and RSS memory. Rejects before socket queuing.',
    whyCheap: 'Local Node.js process telemetry; no external network or database round-trip.',
    failMode: 'Edge Terminate',
    statusCode: '503 OVERLOADED',
    latencyUs: '15 µs',
  },
  {
    order: '03',
    key: 'cors',
    name: 'CORS Preflight Evaluation',
    desc: 'Responds to OPTIONS preflight immediately with configured Access-Control-* headers.',
    whyCheap: 'Static origin matching; bypasses authentication and upstreams completely.',
    failMode: 'Edge Terminate',
    statusCode: '204 NO CONTENT',
    latencyUs: '20 µs',
  },
  {
    order: '04',
    key: 'ip-limit',
    name: 'Global IP Rate Limiting',
    desc: 'Sliding window rate limit by client IP in local memory to prevent layer 7 flood attacks.',
    whyCheap: 'Fast in-process token bucket; protects cryptographic auth from DDoS.',
    failMode: 'Fail Open',
    statusCode: '429 TOO MANY REQUESTS',
    latencyUs: '30 µs',
  },
  {
    order: '05',
    key: 'route',
    name: 'Prefix & Route Match',
    desc: 'Matches request path against gateway prefix tree; validates HTTP method.',
    whyCheap: 'Radix tree path lookup in static route table.',
    failMode: 'Edge Terminate',
    statusCode: '404 NOT FOUND',
    latencyUs: '40 µs',
  },
  {
    order: '06',
    key: 'auth',
    name: 'RS256 JWT Authentication',
    desc: 'Validates asymmetric RSA cryptographic signature, expiration, issuer, audience, and denylist.',
    whyCheap: 'Placed after route check so public endpoints skip crypto cost.',
    failMode: 'Fail Closed',
    statusCode: '401 UNAUTHORIZED',
    latencyUs: '220 µs',
  },
  {
    order: '07',
    key: 'authz',
    name: 'Role-Based Access Control',
    desc: 'Compares token claims and roles against the route policy requirement.',
    whyCheap: 'In-memory string set comparison from decoded JWT claims.',
    failMode: 'Fail Closed',
    statusCode: '403 FORBIDDEN',
    latencyUs: '15 µs',
  },
  {
    order: '08',
    key: 'user-limit',
    name: 'Per-User Distributed Rate Limit',
    desc: 'Redis-backed token bucket keyed by authenticated subject ID to enforce tier quotas.',
    whyCheap: 'Evaluated only for valid users; avoids wasting Redis bandwidth on unauthenticated requests.',
    failMode: 'Fail Open',
    statusCode: '429 RATE_LIMITED',
    latencyUs: '450 µs',
  },
  {
    order: '09',
    key: 'body',
    name: 'Streaming Body Guard',
    desc: 'Enforces byte length limits while streaming chunks, aborting oversized payloads early.',
    whyCheap: 'Streams without buffering entire multi-megabyte payloads in RAM.',
    failMode: 'Fail Closed',
    statusCode: '413 PAYLOAD TOO LARGE',
    latencyUs: 'Streaming',
  },
  {
    order: '10',
    key: 'cache',
    name: 'Cache Key Generation & Lookup',
    desc: 'Checks Redis cache for authenticated route and subject key. Serves HIT without calling upstream.',
    whyCheap: 'Runs AFTER auth to prevent cross-tenant data leaks; saves 100% of upstream compute.',
    failMode: 'Fail Open',
    statusCode: '200 (x-cache: HIT)',
    latencyUs: '350 µs',
  },
  {
    order: '11',
    key: 'proxy',
    name: 'Circuit Breaker & Load Balancing',
    desc: 'Picks healthy instance via round-robin, checks closed/half-open breaker, streams request.',
    whyCheap: 'Fails fast if all replicas are down; prevents cascading upstream thread starvation.',
    failMode: 'Fail Fast',
    statusCode: '503 SERVICE UNAVAILABLE',
    latencyUs: '1.2 ms',
  },
  {
    order: '12',
    key: 'response',
    name: 'Response Header Sanitization',
    desc: 'Strips sensitive hop-by-hop headers, backend server fingerprints, and internal cookies.',
    whyCheap: 'O(N) header filtering on outbound stream.',
    failMode: 'Pass-through',
    statusCode: '200 OK',
    latencyUs: '25 µs',
  },
  {
    order: '13',
    key: 'output',
    name: 'Output Tracing & Cache Injection',
    desc: 'Adds x-request-id, x-cache, and x-gateway-trace headers; stores cacheable responses.',
    whyCheap: 'Async cache write without blocking client response stream.',
    failMode: 'Pass-through',
    statusCode: '200 OK',
    latencyUs: '35 µs',
  },
  {
    order: '14',
    key: 'accounting',
    name: 'Metrics & Structured Audit Log',
    desc: 'Emits Prometheus latency histograms and JSON audit logs to the admin ring buffer.',
    whyCheap: 'Non-blocking in-memory ring buffer insertion and Prometheus counter tick.',
    failMode: 'Pass-through',
    statusCode: '200 OK',
    latencyUs: '20 µs',
  },
];

interface Pillar {
  id: string;
  title: string;
  headline: string;
  desc: string;
  badge: string;
  accentColor: string;
  borderColor: string;
  bgLight: string;
  icon: typeof Cpu;
  technicalDetails: string[];
}

const PILLARS: Pillar[] = [
  {
    id: 'load-balancing',
    title: '1. Load Balancing',
    headline: 'High-Availability Traffic Distribution',
    desc: 'Distributes incoming requests evenly across healthy backend instances using round-robin and active health probes. Isolates slow instances and prevents cascade failures.',
    badge: 'Round-Robin & Probing',
    accentColor: '#ff5e1f',
    borderColor: 'border-[#ff5e1f]/40',
    bgLight: 'bg-[#ff5e1f]/10 text-[#ff854d]',
    icon: Cpu,
    technicalDetails: [
      'Active background HTTP health checks on /health',
      'Circuit transitions: Closed -> Open after 5 consecutive failures',
      'Zero-downtime rolling deploys with drain delay',
    ],
  },
  {
    id: 'ddos-waf',
    title: '2. Attack Mitigation',
    headline: 'Perimeter Defense & WAF Shielding',
    desc: 'Origin web servers are shielded in private subnets with 0 public ports. Malformed payloads, volumetric flood attacks, and spoofed headers are rejected at the edge.',
    badge: 'Origin Masking & WAF',
    accentColor: '#10b981',
    borderColor: 'border-emerald-500/40',
    bgLight: 'bg-emerald-500/10 text-emerald-400',
    icon: ShieldCheck,
    technicalDetails: [
      'Drops forged x-user-* identity headers at Stage 01',
      'Sliding window IP rate limiting at Stage 04',
      'Streaming body byte limits prevent memory exhaustion',
    ],
  },
  {
    id: 'caching',
    title: '3. Global Edge Caching',
    headline: 'Sub-Millisecond Response Times',
    desc: 'Caches idempotent GET/HEAD responses in high-speed Redis. Answers subsequent requests directly from memory with 0ms upstream latency and bandwidth reduction.',
    badge: 'Per-User & Tenant TTLs',
    accentColor: '#f59e0b',
    borderColor: 'border-amber-500/40',
    bgLight: 'bg-amber-500/10 text-amber-400',
    icon: Zap,
    technicalDetails: [
      'Tenant-isolated cache keys: user:{sub}:{route}',
      'Enforces Cache-Control and Vary: accept headers',
      'Automatic cache bypass when Redis is unreachable (fails open)',
    ],
  },
  {
    id: 'ssl-tls',
    title: '4. SSL/TLS Termination',
    headline: 'Cryptographic Offload & Modern Cipher Support',
    desc: 'Handles heavy asymmetric TLS handshakes at the edge. Internal microservices communicate over fast, private VPC protocols without computational overhead.',
    badge: 'TLS 1.3 & Crypto Offload',
    accentColor: '#3b82f6',
    borderColor: 'border-blue-500/40',
    bgLight: 'bg-blue-500/10 text-blue-400',
    icon: Lock,
    technicalDetails: [
      'Zero crypto computation on upstream application servers',
      'Centralized certificate renewal and revocation',
      'HTTP/2 multiplexing reduces connection latency',
    ],
  },
];

export function HomePage() {
  useDocumentTitle('Reverse Proxy · Architecture & Interactive Guide');
  const scope = useRef<HTMLDivElement>(null);
  const flowSvgRef = useRef<SVGSVGElement>(null);
  const packetRef = useRef<SVGCircleElement>(null);
  const packetGlowRef = useRef<SVGCircleElement>(null);
  const statusLabelRef = useRef<HTMLSpanElement>(null);

  const reduced = useReducedMotion();
  const [buggyOrder, setBuggyOrder] = useState(false);
  const [copied, setCopied] = useState(false);
  const [proxyType, setProxyType] = useState<'reverse' | 'forward'>('reverse');
  const [activeScenario, setActiveScenario] = useState<SimulationScenario>('normal');
  const [selectedStageKey, setSelectedStageKey] = useState<string>('auth');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedPillarId, setFocusedPillarId] = useState<string | null>(null);

  const selectedStage: StageDetail = useMemo(
    () => EXTENDED_STAGES.find((s) => s.key === selectedStageKey) ?? EXTENDED_STAGES[5]!,
    [selectedStageKey],
  );

  const filteredStages = useMemo(() => {
    if (!searchQuery.trim()) return EXTENDED_STAGES;
    const q = searchQuery.toLowerCase();
    return EXTENDED_STAGES.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.desc.toLowerCase().includes(q) ||
        s.statusCode.toLowerCase().includes(q) ||
        s.key.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  // Clean Entrance Animations (NO buggy ScrollTrigger batch overwrite!)
  useGSAP(
    () => {
      if (reduced) return;

      gsap.from('.hero-anim', {
        y: 20,
        opacity: 0,
        duration: motion.slower,
        stagger: 0.08,
        ease: motion.ease.emphasized,
      });

      gsap.to('.gateway-glow', {
        opacity: 0.85,
        scale: 1.03,
        duration: 1.6,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    },
    { scope, dependencies: [reduced] },
  );

  // GSAP Interactive Packet Simulator
  const triggerSimulation = (scenario: SimulationScenario) => {
    setActiveScenario(scenario);
    if (reduced || !packetRef.current || !packetGlowRef.current) {
      announce(`Simulated scenario: ${scenario}`);
      return;
    }

    const tl = gsap.timeline();
    const clientX = 60;
    const clientY = 140;
    const proxyX = 400;
    const proxyY = 140;
    const upstreamX = 740;
    const upstreamY = scenario === 'failover' ? 210 : 70;

    gsap.set([packetRef.current, packetGlowRef.current], {
      attr: { cx: clientX, cy: clientY, r: 8 },
      opacity: 1,
    });

    if (scenario === 'normal') {
      tl.to([packetRef.current, packetGlowRef.current], {
        attr: { cx: proxyX, cy: proxyY },
        duration: 0.6,
        ease: 'power2.inOut',
      })
        .to(statusLabelRef.current, {
          innerText: 'Terminating TLS & Verifying RS256 JWT…',
          duration: 0.15,
        })
        .to([packetRef.current, packetGlowRef.current], {
          attr: { cx: upstreamX, cy: upstreamY },
          duration: 0.5,
          ease: 'power2.out',
        })
        .to(statusLabelRef.current, {
          innerText: 'Upstream (users-service:3001) returned 200 OK',
          duration: 0.15,
        })
        .to([packetRef.current, packetGlowRef.current], {
          attr: { cx: clientX, cy: clientY },
          duration: 0.6,
          ease: 'power2.inOut',
        });
    } else if (scenario === 'cache') {
      tl.to([packetRef.current, packetGlowRef.current], {
        attr: { cx: proxyX, cy: proxyY },
        duration: 0.5,
        ease: 'power2.inOut',
      })
        .to(statusLabelRef.current, {
          innerText: 'Redis Cache HIT! Returned from edge (0ms)',
          duration: 0.15,
        })
        .to([packetRef.current, packetGlowRef.current], {
          attr: { cx: clientX, cy: clientY },
          duration: 0.5,
          ease: 'power2.out',
        });
    } else if (scenario === 'ratelimit') {
      tl.to([packetRef.current, packetGlowRef.current], {
        attr: { cx: proxyX, cy: proxyY },
        duration: 0.45,
        ease: 'power2.in',
      })
        .to(statusLabelRef.current, {
          innerText: 'Stage 04 IP Limiter: 429 Too Many Requests (Blocked)',
          duration: 0.15,
        })
        .to([packetRef.current, packetGlowRef.current], {
          scale: 1.8,
          opacity: 0,
          duration: 0.25,
          ease: 'power1.out',
        });
    } else if (scenario === 'failover') {
      tl.to([packetRef.current, packetGlowRef.current], {
        attr: { cx: proxyX, cy: proxyY },
        duration: 0.55,
        ease: 'power2.inOut',
      })
        .to(statusLabelRef.current, {
          innerText: 'Instance A probe failed -> Fast failover to Instance B',
          duration: 0.15,
        })
        .to([packetRef.current, packetGlowRef.current], {
          attr: { cx: upstreamX, cy: 210 },
          duration: 0.55,
          ease: 'power2.out',
        })
        .to([packetRef.current, packetGlowRef.current], {
          attr: { cx: clientX, cy: clientY },
          duration: 0.6,
          ease: 'power2.inOut',
        });
    } else if (scenario === 'sanitize') {
      tl.to([packetRef.current, packetGlowRef.current], {
        attr: { cx: proxyX, cy: proxyY },
        duration: 0.55,
        ease: 'power2.inOut',
      })
        .to(statusLabelRef.current, {
          innerText: 'Stage 01: Stripped forged x-user-id & x-internal-* headers',
          duration: 0.15,
        })
        .to([packetRef.current, packetGlowRef.current], {
          attr: { cx: upstreamX, cy: 140 },
          duration: 0.55,
          ease: 'power2.out',
        })
        .to([packetRef.current, packetGlowRef.current], {
          attr: { cx: clientX, cy: clientY },
          duration: 0.6,
          ease: 'power2.inOut',
        });
    }
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(RUN_SNIPPET);
      setCopied(true);
      announce('Run snippet copied to clipboard');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      announce('Clipboard access denied');
    }
  };

  const runPipelineStepAnimation = (stageKey: string) => {
    setSelectedStageKey(stageKey);
    const stage = EXTENDED_STAGES.find((s) => s.key === stageKey);
    if (stage) {
      announce(`Inspecting stage ${stage.order}: ${stage.name}`);
    }
  };

  return (
    <div ref={scope} className="min-h-screen bg-black text-[#f0e3de] antialiased selection:bg-[#ff5e1f] selection:text-white">
      {/* Primary Brand Navigation (Header) - Clean, Uncluttered, App Name: Reverse Proxy */}
      <header className="sticky top-0 z-40 border-b border-[#f0e3de]/15 bg-black/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center gap-2.5 text-base font-bold tracking-tight text-white hover:text-[#ff5e1f] transition-colors">
              <span className="flex size-7 items-center justify-center rounded-xs bg-[#ff5e1f] text-white shadow-sm glow-orange">
                <Network aria-hidden className="size-4" />
              </span>
              <span className="text-base font-extrabold tracking-tight text-white">Reverse Proxy</span>
            </Link>

            {/* Clean Desktop Navigation - Exactly 4 focused links */}
            <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-6 text-xs font-semibold text-[#a39d99]">
              <a href="#definition" className="hover:text-white transition-colors">Architecture</a>
              <a href="#simulator" className="hover:text-white transition-colors">Flow Simulator</a>
              <a href="#pillars" className="hover:text-white transition-colors">Core Pillars</a>
              <a href="#pipeline" className="hover:text-white transition-colors">14-Stage Pipeline</a>
            </nav>
          </div>

          {/* Action CTAs */}
          <div className="flex items-center gap-3">
            <Link
              to="/ops"
              className="inline-flex items-center gap-1.5 rounded-sm border border-[#f0e3de]/20 bg-[#151414] px-3.5 py-1.5 text-xs font-semibold text-[#f0e3de] hover:bg-[#191817] hover:border-[#ff5e1f]/60 hover:text-white transition-all focus-visible:outline-[#ff5e1f]"
            >
              <Activity aria-hidden className="size-3.5 text-[#ff5e1f]" />
              Console
            </Link>
            <Link
              to="/lab"
              className="inline-flex items-center gap-1.5 rounded-sm bg-[#ff5e1f] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#ff7740] active:bg-[#e04b12] shadow-sm transition-all focus-visible:outline-[#ff5e1f] glow-orange"
            >
              <FlaskConical aria-hidden className="size-3.5" />
              Request Lab
              <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        {/* HERO SECTION - Balanced, high contrast, non-truncated layout */}
        <section id="definition" className="relative overflow-hidden border-b border-[#f0e3de]/15 bg-black py-16 sm:py-20 lg:py-24">
          <div className="absolute inset-0 grid-noise pointer-events-none opacity-30" />

          <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <div className="hero-anim inline-flex items-center gap-2 rounded-sm border border-[#ff5e1f]/40 bg-[#ff5e1f]/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-[#ff854d]">
                <ShieldCheck aria-hidden className="size-3.5" />
                Edge Gateway Reference Architecture
              </div>

              <h1 className="hero-anim mt-5 text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl leading-[1.1]">
                What is a <span className="text-[#ff5e1f]">Reverse Proxy?</span>
              </h1>

              <p className="hero-anim mt-5 text-base sm:text-lg leading-relaxed text-[#e2dedb]">
                An intermediate gateway deployed in front of web servers to intercept, inspect, and route client requests. It terminates TLS, absorbs DDoS attacks, caches dynamic data, and load-balances traffic—shielding backend origin servers from direct internet exposure.
              </p>

              {/* Action Buttons */}
              <div className="hero-anim mt-8 flex flex-wrap items-center gap-3">
                <Link
                  to="/lab"
                  className="inline-flex items-center gap-2 rounded-sm bg-[#ff5e1f] px-5 py-3 text-sm font-bold text-white hover:bg-[#ff7740] active:bg-[#e04b12] shadow-md transition-all glow-orange"
                >
                  <FlaskConical aria-hidden className="size-4" />
                  Launch Request Lab
                </Link>
                <a
                  href="#simulator"
                  className="inline-flex items-center gap-2 rounded-sm border border-[#f0e3de]/20 bg-[#151414] px-5 py-3 text-sm font-semibold text-white hover:bg-[#191817] hover:border-[#ff5e1f]/60 transition-all"
                >
                  <Play aria-hidden className="size-4 text-[#ff5e1f]" />
                  Interactive Flow Simulator
                </a>
                <Link
                  to="/ops"
                  className="inline-flex items-center gap-2 rounded-sm border border-[#f0e3de]/20 bg-transparent px-4 py-3 text-sm font-semibold text-[#a39d99] hover:text-white hover:bg-[#151414] transition-all"
                >
                  <Gauge aria-hidden className="size-4" />
                  Live Operations
                </Link>
              </div>
            </div>

            {/* Core Metrics Bar - Clean, perfectly aligned single-row grid */}
            <div className="hero-anim mt-14 grid grid-cols-2 gap-4 border-t border-[#f0e3de]/15 pt-8 sm:grid-cols-4">
              <div className="rounded-sm border border-[#f0e3de]/15 bg-[#151414] p-4.5 hover:border-[#ff5e1f]/40 transition-colors">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#a39d99]">Pipeline Stages</p>
                <p className="num mt-1 text-2xl font-bold font-mono text-white">14</p>
                <p className="mt-1 text-[11px] text-[#a39d99]">Cheap checks first</p>
              </div>

              <div className="rounded-sm border border-[#f0e3de]/15 bg-[#151414] p-4.5 hover:border-[#ff5e1f]/40 transition-colors">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#a39d99]">Auth Verification</p>
                <p className="mt-1 text-2xl font-bold font-mono text-[#ff854d]">RS256</p>
                <p className="mt-1 text-[11px] text-[#a39d99]">Asymmetric JWKS</p>
              </div>

              <div className="rounded-sm border border-[#f0e3de]/15 bg-[#151414] p-4.5 hover:border-[#ff5e1f]/40 transition-colors">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#a39d99]">Origin Exposure</p>
                <p className="mt-1 text-2xl font-bold font-mono text-emerald-400">0 Ports</p>
                <p className="mt-1 text-[11px] text-[#a39d99]">Private VPC subnet</p>
              </div>

              <div className="rounded-sm border border-[#f0e3de]/15 bg-[#151414] p-4.5 hover:border-[#ff5e1f]/40 transition-colors">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#a39d99]">Failover Speed</p>
                <p className="num mt-1 text-2xl font-bold font-mono text-white">&lt; 2ms</p>
                <p className="mt-1 text-[11px] text-[#a39d99]">Circuit breaker trip</p>
              </div>
            </div>
          </div>
        </section>

        {/* INTERACTIVE GSAP FLOW SIMULATOR */}
        <section id="simulator" className="border-b border-[#f0e3de]/15 bg-[#0a0a0a] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <p className="label">Live Topology Simulator</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                Watch The Reverse Proxy In Motion
              </h2>
              <p className="mt-3 text-sm text-[#e2dedb] leading-relaxed">
                Click any scenario below to dispatch a real-time animated request packet through the reverse proxy topology. Observe how TLS decryption, cache consultation, header sanitization, and upstream circuit breaking operate.
              </p>
            </div>

            {/* Scenario Buttons */}
            <div className="mt-6 flex flex-wrap gap-2.5" role="group" aria-label="Simulation Scenarios">
              <button
                type="button"
                onClick={() => triggerSimulation('normal')}
                className={cn(
                  'rounded-sm px-3.5 py-2 text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer',
                  activeScenario === 'normal'
                    ? 'bg-[#ff5e1f] text-white shadow-sm glow-orange'
                    : 'bg-[#151414] border border-[#f0e3de]/20 text-[#f0e3de] hover:border-[#ff5e1f]/50',
                )}
              >
                <Zap aria-hidden className="size-3.5 text-white" />
                Normal GET /users/1 (200 OK)
              </button>
              <button
                type="button"
                onClick={() => triggerSimulation('cache')}
                className={cn(
                  'rounded-sm px-3.5 py-2 text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer',
                  activeScenario === 'cache'
                    ? 'bg-[#ff5e1f] text-white shadow-sm glow-orange'
                    : 'bg-[#151414] border border-[#f0e3de]/20 text-[#f0e3de] hover:border-[#ff5e1f]/50',
                )}
              >
                <Sparkles aria-hidden className="size-3.5 text-amber-300" />
                Cache HIT (0ms Edge Return)
              </button>
              <button
                type="button"
                onClick={() => triggerSimulation('sanitize')}
                className={cn(
                  'rounded-sm px-3.5 py-2 text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer',
                  activeScenario === 'sanitize'
                    ? 'bg-[#ff5e1f] text-white shadow-sm glow-orange'
                    : 'bg-[#151414] border border-[#f0e3de]/20 text-[#f0e3de] hover:border-[#ff5e1f]/50',
                )}
              >
                <ShieldCheck aria-hidden className="size-3.5 text-emerald-300" />
                Strip Forged Headers (WAF)
              </button>
              <button
                type="button"
                onClick={() => triggerSimulation('ratelimit')}
                className={cn(
                  'rounded-sm px-3.5 py-2 text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer',
                  activeScenario === 'ratelimit'
                    ? 'bg-[#ff5e1f] text-white shadow-sm glow-orange'
                    : 'bg-[#151414] border border-[#f0e3de]/20 text-[#f0e3de] hover:border-[#ff5e1f]/50',
                )}
              >
                <ShieldAlert aria-hidden className="size-3.5 text-red-300" />
                DDoS Flood (429 Dropped)
              </button>
              <button
                type="button"
                onClick={() => triggerSimulation('failover')}
                className={cn(
                  'rounded-sm px-3.5 py-2 text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer',
                  activeScenario === 'failover'
                    ? 'bg-[#ff5e1f] text-white shadow-sm glow-orange'
                    : 'bg-[#151414] border border-[#f0e3de]/20 text-[#f0e3de] hover:border-[#ff5e1f]/50',
                )}
              >
                <RefreshCw aria-hidden className="size-3.5 text-blue-300" />
                Replica Failover (Circuit)
              </button>
            </div>

            {/* SVG Visualizer Canvas */}
            <div className="mt-6 rounded-sm border border-[#f0e3de]/20 bg-black p-6 shadow-2xl relative overflow-hidden">
              {/* Telemetry Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0e3de]/15 pb-4 mb-4">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-[#ff5e1f]">STATUS:</span>
                  <span ref={statusLabelRef} className="font-mono font-medium text-white">
                    Ready to dispatch packet. Click a scenario button above.
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs text-[#a39d99]">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-emerald-400" /> 3 Upstreams Healthy
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#ff5e1f]" /> Circuit: CLOSED
                  </span>
                </div>
              </div>

              {/* Responsive SVG Diagram */}
              <div className="w-full overflow-x-auto py-2">
                <svg
                  ref={flowSvgRef}
                  viewBox="0 0 840 280"
                  className="w-full min-w-[720px] h-auto select-none"
                  aria-label="Reverse Proxy Interactive Packet Diagram"
                >
                  <defs>
                    <linearGradient id="edgeGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#ff5e1f" stopOpacity="0.8" />
                      <stop offset="100%" stopColor="#ff854d" stopOpacity="0.4" />
                    </linearGradient>
                    <filter id="glow">
                      <feGaussianBlur stdDeviation="3.5" result="coloredBlur" />
                      <feMerge>
                        <feMergeNode in="coloredBlur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {/* Paths */}
                  <path d="M 120 140 L 315 140" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="2.5" strokeDasharray="4 4" />
                  <path d="M 485 140 C 560 140, 600 70, 680 70" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="2.5" />
                  <path d="M 485 140 L 680 140" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="2.5" />
                  <path d="M 485 140 C 560 140, 600 210, 680 210" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="2.5" />

                  {/* Boundary Line */}
                  <line x1="220" y1="20" x2="220" y2="260" stroke="#ff5e1f" strokeWidth="1" strokeDasharray="3 3" opacity="0.4" />
                  <text x="215" y="32" textAnchor="end" fill="#a39d99" fontSize="10" fontFamily="sans-serif">Public Internet</text>
                  <text x="225" y="32" textAnchor="start" fill="#ff5e1f" fontSize="10" fontFamily="sans-serif">Protected Boundary</text>

                  {/* NODE 1: Client */}
                  <g transform="translate(60, 140)">
                    <rect x="-50" y="-45" width="100" height="90" rx="8" fill="#151414" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="1.5" />
                    <circle cx="0" cy="-15" r="14" fill="#1f1e1d" />
                    <text x="0" y="-10" textAnchor="middle" fill="#f0e3de" fontSize="11" fontWeight="bold">USER</text>
                    <text x="0" y="15" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="600">Client Device</text>
                    <text x="0" y="30" textAnchor="middle" fill="#a39d99" fontSize="9">Public IP (203.0.113.8)</text>
                  </g>

                  {/* NODE 2: FASTIFY REVERSE PROXY */}
                  <g transform="translate(400, 140)">
                    <rect
                      x="-85"
                      y="-70"
                      width="170"
                      height="140"
                      rx="10"
                      fill="#191817"
                      stroke="#ff5e1f"
                      strokeWidth="2"
                      className="gateway-glow"
                    />
                    <rect x="-80" y="-65" width="160" height="130" rx="8" fill="#151414" />
                    
                    <circle cx="0" cy="-35" r="15" fill="url(#edgeGrad)" />
                    <text x="0" y="-30" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold">EDGE</text>
                    
                    <text x="0" y="-7" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="bold">REVERSE PROXY</text>
                    <text x="0" y="11" textAnchor="middle" fill="#ff854d" fontSize="10" fontWeight="600">Port 8080 · Single Ingress</text>
                    
                    <line x1="-65" y1="22" x2="65" y2="22" stroke="rgba(240, 227, 222, 0.15)" strokeWidth="1" />
                    
                    <text x="0" y="37" textAnchor="middle" fill="#e2dedb" fontSize="9.5">✓ TLS / SSL Termination</text>
                    <text x="0" y="50" textAnchor="middle" fill="#e2dedb" fontSize="9.5">✓ JWT Auth & Header Strip</text>
                    <text x="0" y="63" textAnchor="middle" fill="#e2dedb" fontSize="9.5">✓ Redis Cache & Load Balancer</text>
                  </g>

                  {/* NODE 3: Upstream 1 */}
                  <g transform="translate(740, 70)">
                    <rect x="-60" y="-28" width="120" height="56" rx="6" fill="#151414" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="1.5" />
                    <circle cx="-42" cy="0" r="5" fill="#10b981" />
                    <text x="8" y="-5" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="600">users-svc : 3001</text>
                    <text x="8" y="12" textAnchor="middle" fill="#a39d99" fontSize="9">Internal VPC (Healthy)</text>
                  </g>

                  {/* NODE 4: Upstream 2 */}
                  <g transform="translate(740, 140)">
                    <rect x="-60" y="-28" width="120" height="56" rx="6" fill="#151414" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="1.5" />
                    <circle cx="-42" cy="0" r="5" fill="#10b981" />
                    <text x="8" y="-5" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="600">catalog-svc : 3002</text>
                    <text x="8" y="12" textAnchor="middle" fill="#a39d99" fontSize="9">Internal VPC (Healthy)</text>
                  </g>

                  {/* NODE 5: Upstream 3 */}
                  <g transform="translate(740, 210)">
                    <rect x="-60" y="-28" width="120" height="56" rx="6" fill="#151414" stroke="rgba(240, 227, 222, 0.25)" strokeWidth="1.5" />
                    <circle cx="-42" cy="0" r="5" fill="#10b981" />
                    <text x="8" y="-5" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="600">orders-svc : 3003</text>
                    <text x="8" y="12" textAnchor="middle" fill="#a39d99" fontSize="9">Internal VPC (Healthy)</text>
                  </g>

                  {/* Animated Packet */}
                  <circle ref={packetGlowRef} cx="60" cy="140" r="12" fill="#ff5e1f" opacity="0" filter="url(#glow)" />
                  <circle ref={packetRef} cx="60" cy="140" r="8" fill="#ffffff" stroke="#ff5e1f" strokeWidth="2.5" opacity="0" />
                </svg>
              </div>

              <div className="mt-4 rounded-sm border border-[#ff5e1f]/20 bg-[#151414] p-3 text-xs text-[#a39d99] flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-white">Architecture Guarantee:</strong> Backend microservices publish 0 public ports. All traffic is authenticated, encrypted, and rate-limited at the Reverse Proxy perimeter.
                </span>
                <Link to="/lab" className="text-[#ff5e1f] font-semibold hover:underline shrink-0">
                  Inspect in Request Lab →
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* REVERSE PROXY VS FORWARD PROXY */}
        <section className="border-b border-[#f0e3de]/15 bg-black py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <p className="label">Conceptual Comparison</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                Reverse Proxy vs. Forward Proxy
              </h2>
              <p className="mt-3 text-sm text-[#e2dedb] leading-relaxed">
                While both are proxy servers, they solve fundamentally inverted architectural problems. A forward proxy acts on behalf of <em>clients</em>; a reverse proxy acts on behalf of <em>servers</em>.
              </p>
            </div>

            {/* Toggle */}
            <div className="mt-8 inline-flex rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={proxyType === 'reverse'}
                onClick={() => setProxyType('reverse')}
                className={cn(
                  'rounded-xs px-5 py-2 text-xs font-semibold transition-all cursor-pointer',
                  proxyType === 'reverse'
                    ? 'bg-[#ff5e1f] text-white shadow-sm glow-orange'
                    : 'text-[#a39d99] hover:text-white',
                )}
              >
                Reverse Proxy (Server-Facing Gateway)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={proxyType === 'forward'}
                onClick={() => setProxyType('forward')}
                className={cn(
                  'rounded-xs px-5 py-2 text-xs font-semibold transition-all cursor-pointer',
                  proxyType === 'forward'
                    ? 'bg-[#ff5e1f] text-white shadow-sm glow-orange'
                    : 'text-[#a39d99] hover:text-white',
                )}
              >
                Forward Proxy (Client-Facing Gateway)
              </button>
            </div>

            {/* Dynamic Comparison Panel */}
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div className="rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-6 shadow-xl">
                <div className="flex items-center justify-between">
                  <Badge tone={proxyType === 'reverse' ? 'info' : 'neutral'}>
                    {proxyType === 'reverse' ? 'Server-Side Protection' : 'Client-Side Protection'}
                  </Badge>
                  <span className="text-xs font-mono text-[#a39d99]">
                    {proxyType === 'reverse' ? 'Clients -> Reverse Proxy -> Origin' : 'Clients -> Forward Proxy -> Internet'}
                  </span>
                </div>

                <h3 className="mt-4 text-xl font-bold text-white">
                  {proxyType === 'reverse'
                    ? 'Reverse Proxy: Sits in front of origin servers'
                    : 'Forward Proxy: Sits in front of clients'}
                </h3>

                <p className="mt-3 text-sm text-[#e2dedb] leading-relaxed">
                  {proxyType === 'reverse'
                    ? 'A reverse proxy intercepts requests from the internet before they reach your backend infrastructure. The client believes it is talking directly to the origin, while the origin servers remain completely anonymous in a private network.'
                    : 'A forward proxy sits on the client internal network (e.g., an office LAN or university). When clients attempt to access external websites, all traffic flows through the forward proxy first, masking the client IP from destination servers.'}
                </p>

                <div className="mt-6 space-y-3 border-t border-[#f0e3de]/15 pt-4 text-xs">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 aria-hidden className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white">Who is protected:</strong>{' '}
                      <span className="text-[#e2dedb]">
                        {proxyType === 'reverse'
                          ? 'Backend origin web servers, microservices, and databases.'
                          : 'User machines, employee devices, and corporate network perimeter.'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 aria-hidden className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white">Who is hidden:</strong>{' '}
                      <span className="text-[#e2dedb]">
                        {proxyType === 'reverse'
                          ? 'The real IP addresses, server topology, and port numbers of origin servers.'
                          : 'The individual user IP address and geographical location.'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 aria-hidden className="size-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white">Primary use cases:</strong>{' '}
                      <span className="text-[#e2dedb]">
                        {proxyType === 'reverse'
                          ? 'Load balancing, DDoS protection, edge caching, SSL/TLS offloading, API authentication.'
                          : 'Corporate content filtering, browsing privacy, bypassing geo-restrictions, egress monitoring.'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Capability Matrix Table */}
              <div className="rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-6 shadow-xl">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#a39d99]">
                  Direct Capability Matrix
                </h4>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#f0e3de]/15 text-[#a39d99]">
                        <th className="py-2.5 font-semibold">Capability</th>
                        <th className="py-2.5 font-semibold">Forward Proxy</th>
                        <th className="py-2.5 font-semibold text-[#ff854d]">Reverse Proxy (Ours)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0e3de]/10 text-[#f0e3de]">
                      <tr>
                        <td className="py-2.5 font-medium text-white">Load Balancing</td>
                        <td className="py-2.5 text-[#a39d99]">No</td>
                        <td className="py-2.5 text-emerald-400 font-semibold">Yes (Round-robin / least conn)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 font-medium text-white">SSL Termination</td>
                        <td className="py-2.5 text-[#a39d99]">Rare (MITM inspect)</td>
                        <td className="py-2.5 text-emerald-400 font-semibold">Yes (Offload origin crypto)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 font-medium text-white">Edge Caching</td>
                        <td className="py-2.5 text-[#a39d99]">Client-side only</td>
                        <td className="py-2.5 text-emerald-400 font-semibold">Yes (Per-user & Global Redis)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 font-medium text-white">DDoS Scrubbing</td>
                        <td className="py-2.5 text-[#a39d99]">No</td>
                        <td className="py-2.5 text-emerald-400 font-semibold">Yes (Shields backend servers)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 font-medium text-white">JWT Authentication</td>
                        <td className="py-2.5 text-[#a39d99]">No</td>
                        <td className="py-2.5 text-emerald-400 font-semibold">Yes (RS256 & JWKS validation)</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* THE 4 PILLARS - Fixed card disappearance issue! Always 100% visible, fully opaque */}
        <section id="pillars" className="border-b border-[#f0e3de]/15 bg-[#0a0a0a] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-3xl">
                <p className="label">Core Architectural Benefits</p>
                <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  The 4 Pillars of a Production Reverse Proxy
                </h2>
                <p className="mt-3 text-sm text-[#e2dedb] leading-relaxed">
                  Deploying a reverse proxy eliminates single points of failure, hardens system perimeter security, and accelerates end-user response times. Click any card to inspect technical specifications.
                </p>
              </div>

              {focusedPillarId && (
                <button
                  type="button"
                  onClick={() => setFocusedPillarId(null)}
                  className="rounded-xs border border-[#f0e3de]/20 bg-[#151414] px-3 py-1.5 text-xs text-[#f0e3de] hover:bg-[#191817]"
                >
                  Show All 4 Pillars
                </button>
              )}
            </div>

            {/* Always-visible 4-Card Grid with high-contrast text and crisp styling */}
            <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                const isFocused = focusedPillarId === pillar.id;

                return (
                  <div
                    key={pillar.id}
                    onClick={() => setFocusedPillarId(isFocused ? null : pillar.id)}
                    className={cn(
                      'rounded-sm border p-6 transition-all duration-150 cursor-pointer flex flex-col justify-between',
                      isFocused
                        ? 'border-[#ff5e1f] bg-[#1a1817] shadow-xl glow-orange ring-1 ring-[#ff5e1f]'
                        : 'border-[#f0e3de]/15 bg-[#151414] hover:border-[#ff5e1f]/50 hover:bg-[#191817]',
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className={cn('flex size-10 items-center justify-center rounded-sm border', pillar.borderColor, pillar.bgLight)}>
                          <Icon aria-hidden className="size-5" />
                        </span>
                        <span className="text-[11px] font-mono font-medium text-[#a39d99]">
                          {isFocused ? 'Focused' : 'Click to inspect'}
                        </span>
                      </div>

                      <h3 className="mt-4 text-lg font-bold text-white">{pillar.title}</h3>
                      <p className="mt-1 text-xs font-semibold text-[#ff854d]">{pillar.headline}</p>
                      <p className="mt-3 text-xs leading-relaxed text-[#e2dedb]">{pillar.desc}</p>
                    </div>

                    <div className="mt-6 pt-4 border-t border-[#f0e3de]/10">
                      <div className="space-y-1.5">
                        {pillar.technicalDetails.map((detail, dIdx) => (
                          <div key={dIdx} className="flex items-start gap-1.5 text-[11px] text-[#a39d99]">
                            <span className="text-[#ff5e1f] mt-0.5">•</span>
                            <span>{detail}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 14-STAGE PIPELINE: CHEAP CHECKS FIRST */}
        <section id="pipeline" className="border-b border-[#f0e3de]/15 bg-black py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-3xl">
                <p className="label">Deterministic Execution Flow</p>
                <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  The 14-Stage Pipeline: Cheap Checks First
                </h2>
                <p className="mt-3 text-sm text-[#e2dedb] leading-relaxed">
                  Every request entering the Fastify reverse proxy walks these 14 stages in order. Cheap in-memory string checks run before expensive cryptographic verification and upstream network sockets.
                </p>
              </div>

              {/* Search Filter */}
              <div className="w-full sm:w-72">
                <label htmlFor="stage-search" className="sr-only">Search Pipeline Stages</label>
                <div className="relative">
                  <Search aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-[#a39d99]" />
                  <input
                    id="stage-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search 14 stages by name, code..."
                    className="w-full rounded-sm border border-[#f0e3de]/20 bg-[#151414] pl-9 pr-3 py-2 text-xs text-[#f0e3de] placeholder:text-[#a39d99] focus:border-[#ff5e1f] focus-visible:outline-2 focus-visible:outline-[#ff5e1f]"
                  />
                </div>
              </div>
            </div>

            {/* Stage Selector Grid */}
            <div className="mt-8 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-7">
              {filteredStages.map((stage) => {
                const isSelected = stage.key === selectedStage.key;
                return (
                  <button
                    key={stage.key}
                    type="button"
                    onClick={() => runPipelineStepAnimation(stage.key)}
                    className={cn(
                      'rounded-sm border p-3 text-left transition-all cursor-pointer relative overflow-hidden',
                      isSelected
                        ? 'border-[#ff5e1f] bg-[#1c1a19] shadow-md glow-orange'
                        : 'border-[#f0e3de]/15 bg-[#151414] hover:border-[#f0e3de]/40 hover:bg-[#191817]',
                    )}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-[#ff5e1f]">{stage.order}</span>
                      <span className="text-[10px] font-mono text-[#a39d99]">{stage.latencyUs}</span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-white truncate">{stage.name}</p>
                    <p className="mt-0.5 text-[10px] text-[#a39d99] truncate">{stage.failMode}</p>
                  </button>
                );
              })}
            </div>

            {/* Stage Detail Inspector Card */}
            <div className="mt-6 rounded-sm border border-[#ff5e1f]/40 bg-[#151414] p-6 shadow-2xl">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#f0e3de]/15 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#ff5e1f]">STAGE {selectedStage.order}</span>
                    <Badge tone={selectedStage.failMode === 'Fail Closed' ? 'bad' : 'ok'}>
                      {selectedStage.failMode}
                    </Badge>
                  </div>
                  <h3 className="mt-1 text-2xl font-bold text-white">{selectedStage.name}</h3>
                  <p className="mt-1 text-sm text-[#e2dedb]">{selectedStage.desc}</p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="rounded-xs border border-[#f0e3de]/15 bg-[#191817] px-3 py-1.5 text-right">
                    <p className="text-[10px] uppercase text-[#a39d99]">Typical Cost</p>
                    <p className="font-mono text-xs font-bold text-emerald-400">{selectedStage.latencyUs}</p>
                  </div>
                  <div className="rounded-xs border border-[#f0e3de]/15 bg-[#191817] px-3 py-1.5 text-right">
                    <p className="text-[10px] uppercase text-[#a39d99]">Outcome Code</p>
                    <p className="font-mono text-xs font-bold text-[#ff854d]">{selectedStage.statusCode}</p>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 text-xs">
                <div>
                  <h4 className="font-semibold text-white uppercase tracking-wider text-[11px]">Architectural Rationale</h4>
                  <p className="mt-1 leading-relaxed text-[#e2dedb]">{selectedStage.whyCheap}</p>
                </div>
                <div>
                  <h4 className="font-semibold text-white uppercase tracking-wider text-[11px]">Execution Boundary</h4>
                  <p className="mt-1 leading-relaxed text-[#e2dedb]">
                    Implemented directly in Fastify preHandler lifecycle hooks. If this stage rejects the request, downstream proxy handlers and upstream network sockets are never allocated.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECURITY SHOWCASE: CACHE-BEFORE-AUTH BUG */}
        <section className="border-b border-[#f0e3de]/15 bg-[#0a0a0a] py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <p className="label">Security Deep Dive</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                The "Cache-Before-Auth" Security Flaw
              </h2>
              <p className="mt-3 text-sm text-[#e2dedb] leading-relaxed">
                Why pipeline ordering is the cornerstone of API gateway security. Toggle below to compare a flawed proxy implementation against our secure Fastify pipeline.
              </p>
            </div>

            {/* Toggle */}
            <div className="mt-6 inline-flex rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-1" role="group">
              <button
                type="button"
                aria-pressed={buggyOrder}
                onClick={() => setBuggyOrder(true)}
                className={cn(
                  'rounded-xs px-4 py-2 text-xs font-semibold transition-all cursor-pointer',
                  buggyOrder ? 'bg-red-600 text-white shadow-sm' : 'text-[#a39d99] hover:text-white',
                )}
              >
                Flawed Pipeline (Cache Before Auth)
              </button>
              <button
                type="button"
                aria-pressed={!buggyOrder}
                onClick={() => setBuggyOrder(false)}
                className={cn(
                  'rounded-xs px-4 py-2 text-xs font-semibold transition-all cursor-pointer',
                  !buggyOrder ? 'bg-emerald-600 text-white shadow-sm' : 'text-[#a39d99] hover:text-white',
                )}
              >
                Secure Pipeline (Auth Before Cache)
              </button>
            </div>

            {/* Interactive Dual Comparison Cards */}
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <div className="rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-6 shadow-xl">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  {buggyOrder ? <X aria-hidden className="size-4 text-red-400" /> : <Check aria-hidden className="size-4 text-emerald-400" />}
                  Request 1: User A requests /users/1
                </div>
                <p className="mt-2 text-xs text-[#e2dedb] leading-relaxed">
                  {buggyOrder
                    ? 'The cache is evaluated first using a shared URL key. User A is authenticated and their confidential response is cached globally under key /users/1.'
                    : 'Stage 06 validates User A’s RS256 token first. Stage 10 then caches the response under an isolated, tenant-scoped key: user:u_alice:/users/1.'}
                </p>
                <div className="mono mt-4 rounded-xs border border-[#f0e3de]/10 bg-black p-3 text-[11px] text-[#f0e3de]">
                  {buggyOrder
                    ? 'GET /users/1 -> 200 OK [Stored under generic key "/users/1"]'
                    : 'GET /users/1 -> 200 OK [Stored under isolated key "u_alice:/users/1"]'}
                </div>
              </div>

              <div className="rounded-sm border border-[#f0e3de]/20 bg-[#151414] p-6 shadow-xl">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  {buggyOrder ? <X aria-hidden className="size-4 text-red-400" /> : <Check aria-hidden className="size-4 text-emerald-400" />}
                  Request 2: Attacker (User B) requests /users/1
                </div>
                <p className="mt-2 text-xs text-[#e2dedb] leading-relaxed">
                  {buggyOrder
                    ? 'CRITICAL LEAK: The cache returns User A’s confidential response BEFORE checking User B’s token or roles! Unauthenticated callers receive private customer data.'
                    : 'PROTECTED: Stage 06 and 07 reject User B immediately with 403 Forbidden. The cache lookup is never reached, preventing any cross-tenant data leak.'}
                </p>
                <div
                  className={cn(
                    'mono mt-4 rounded-xs border p-3 text-[11px] font-semibold',
                    buggyOrder
                      ? 'border-red-500/40 bg-red-950/40 text-red-400'
                      : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-400',
                  )}
                >
                  {buggyOrder
                    ? '200 OK with User A body leaked! [HIGH SEVERITY CVE]'
                    : '403 FORBIDDEN [Rejected at Stage 07 Authz; Cache untampered]'}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* QUICKSTART TERMINAL RUNNER */}
        <section className="border-b border-[#f0e3de]/15 bg-black py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="grid gap-8 lg:grid-cols-2 items-center">
              <div>
                <p className="label">Launch Locally</p>
                <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  Run Reverse Proxy In 30 Seconds
                </h2>
                <p className="mt-3 text-sm text-[#e2dedb] leading-relaxed">
                  Everything is preconfigured in a single Docker Compose specification: the Fastify reverse proxy gateway on port 8080, three microservice upstreams, and a real Redis cache instance.
                </p>

                <div className="mt-6 flex flex-wrap gap-2.5">
                  <Link
                    to="/lab"
                    className="inline-flex items-center gap-1.5 rounded-sm bg-[#ff5e1f] px-4 py-2 text-xs font-bold text-white hover:bg-[#ff7740] shadow-sm glow-orange"
                  >
                    <FlaskConical aria-hidden className="size-3.5" />
                    Open Request Lab
                  </Link>
                  <Link
                    to="/ops"
                    className="inline-flex items-center gap-1.5 rounded-sm border border-[#f0e3de]/20 bg-[#151414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#191817]"
                  >
                    <Activity aria-hidden className="size-3.5 text-[#ff5e1f]" />
                    Live Operations
                  </Link>
                  <Link
                    to="/config"
                    className="inline-flex items-center gap-1.5 rounded-sm border border-[#f0e3de]/20 bg-[#151414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#191817]"
                  >
                    <Terminal aria-hidden className="size-3.5" />
                    Config Explorer
                  </Link>
                </div>
              </div>

              {/* Terminal Code Block */}
              <div className="rounded-sm border border-[#f0e3de]/20 bg-black p-4 shadow-2xl relative">
                <div className="flex items-center justify-between border-b border-[#f0e3de]/15 pb-3">
                  <div className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-red-500/80" />
                    <span className="size-2.5 rounded-full bg-amber-500/80" />
                    <span className="size-2.5 rounded-full bg-emerald-500/80" />
                    <span className="ml-2 font-mono text-[11px] text-[#a39d99]">bash - fastify-gateway-run.sh</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copySnippet()}
                    className="inline-flex items-center gap-1.5 rounded-xs border border-[#f0e3de]/20 bg-[#151414] px-2.5 py-1 text-xs text-[#f0e3de] hover:bg-[#191817] hover:text-white transition-all cursor-pointer focus-visible:outline-[#ff5e1f]"
                  >
                    {copied ? <Check aria-hidden className="size-3.5 text-emerald-400" /> : <Copy aria-hidden className="size-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <pre className="mono mt-3 overflow-x-auto text-[11px] leading-5 text-[#f0e3de] p-2 bg-[#080808] rounded-xs">
                  {RUN_SNIPPET}
                </pre>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="bg-[#080808] text-[#a39d99] text-xs border-t border-[#f0e3de]/15">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <div className="grid grid-cols-2 gap-8 md:grid-cols-4 lg:grid-cols-5">
            <div className="col-span-2">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <span className="flex size-6 items-center justify-center rounded-xs bg-[#ff5e1f] text-white">
                  <Network aria-hidden className="size-3.5" />
                </span>
                Reverse Proxy
              </div>
              <p className="mt-3 text-xs leading-relaxed max-w-sm text-[#a39d99]">
                High-performance token-driven reverse proxy architecture built with Fastify, Redis, GSAP, and strict WCAG 2.2 AA accessibility.
              </p>
              <p className="mt-3 text-[11px] text-[#a39d99]/70">
                Primary Brand Focus Ring: <code className="text-[#ff5e1f]">#ff5e1f</code>
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-white">Architecture</p>
              <ul className="mt-3 space-y-2">
                <li><a href="#definition" className="hover:text-white transition-colors">Overview</a></li>
                <li><a href="#simulator" className="hover:text-white transition-colors">Flow Simulator</a></li>
                <li><a href="#pillars" className="hover:text-white transition-colors">Core Pillars</a></li>
                <li><a href="#pipeline" className="hover:text-white transition-colors">14-Stage Pipeline</a></li>
              </ul>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-white">Console</p>
              <ul className="mt-3 space-y-2">
                <li><Link to="/lab" className="hover:text-white transition-colors">Request Lab</Link></li>
                <li><Link to="/ops" className="hover:text-white transition-colors">Live Operations</Link></li>
                <li><Link to="/ops/upstreams" className="hover:text-white transition-colors">Upstream Health</Link></li>
                <li><Link to="/chaos" className="hover:text-white transition-colors">Chaos Lab</Link></li>
              </ul>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-white">Standards</p>
              <ul className="mt-3 space-y-2">
                <li><a href="https://www.rfc-editor.org/rfc/rfc9110.html" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">RFC 9110 HTTP</a></li>
                <li><a href="https://fastify.dev/" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">Fastify Docs</a></li>
                <li><Link to="/config" className="hover:text-white transition-colors">gateway.yaml</Link></li>
              </ul>
            </div>
          </div>

          <div className="mt-10 border-t border-[#f0e3de]/10 pt-6 flex flex-wrap items-center justify-between gap-4 text-[11px] text-[#a39d99]">
            <p>© 2026 Reverse Proxy · Fastify Production Reverse Proxy Architecture.</p>
            <div className="flex items-center gap-4">
              <a href="#definition" className="hover:text-white transition-colors">Back to Top ↑</a>
              <Link to="/lab" className="text-[#ff5e1f] hover:underline font-semibold">Launch Request Lab →</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
