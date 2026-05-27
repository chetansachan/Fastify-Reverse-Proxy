// [fastify-proxy]: draft implementation v1
import { useRef } from 'react';
import { useGSAP } from '@gsap/react';
import { AlertTriangle, Check, HelpCircle, Minus, X } from 'lucide-react';
import type { LabAnalysis, LabAnalysisStage } from '../../lab/types';
import { cn } from '../../lib/cn';
import { gsap, registerGsap } from '../../motion/gsap';
import { motion } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/useReducedMotion';

registerGsap();

function StageIcon({ stage }: { stage: LabAnalysisStage }) {
  if (stage.status === 'stopped') return <X aria-hidden className="size-4 text-red-400" />;
  if (stage.status === 'passed') return <Check aria-hidden className="size-4 text-emerald-400" />;
  if (stage.status === 'skipped') return <Minus aria-hidden className="size-4 text-[#a39d99]/40" />;
  return <HelpCircle aria-hidden className="size-4 text-[#a39d99]" />;
}

export function PipelineLane({
  analysis,
  responseId,
}: {
  analysis: LabAnalysis | null;
  responseId: string | null;
}) {
  const scope = useRef<HTMLDivElement>(null);
  const packet = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      const element = packet.current;
      const lane = scope.current;
      if (!element || !lane) return;

      const terminal = analysis?.terminal ?? null;
      const target = terminal ? rows.current[terminal.index] : null;

      if (reduced || !analysis || !target || analysis.networkError) {
        gsap.set(element, { opacity: 0 });
        return;
      }

      const laneTop = lane.getBoundingClientRect().top;
      const targetTop = target.getBoundingClientRect().top - laneTop + target.offsetHeight / 2;
      const duration = Math.min(motion.packetMax, motion.packetPerStage * (terminal?.index ?? 0) + 0.2);

      gsap.set(element, { opacity: 1, y: 0 });
      const timeline = gsap.timeline();
      timeline.to(element, { y: targetTop, duration, ease: motion.ease.emphasized });
      timeline.to(element, { opacity: 0, duration: motion.instant });

      return () => {
        timeline.kill();
      };
    },
    { scope, dependencies: [responseId, reduced] },
  );

  return (
    <div ref={scope} className="relative">
      <div
        ref={packet}
        aria-hidden
        className="pointer-events-none absolute right-3 top-0 z-10 size-2.5 rounded-full bg-[#ff5e1f] opacity-0 shadow-[0_0_12px_#ff5e1f]"
      />

      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#a39d99]">
        <span className="font-semibold uppercase tracking-wider text-[11px]">Execution Stages (Top to Bottom)</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 bg-[#ff5e1f]" /> measured
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 border-t border-dashed border-[#a39d99]" /> inferred
          </span>
        </span>
      </div>

      <ol
        aria-label="Gateway pipeline stages"
        aria-busy={analysis?.terminal ? undefined : false}
        className="space-y-1.5"
      >
        {analysis?.stages.map((stage) => {
          const isTerminal = analysis.terminal?.index === stage.index;
          return (
            <li
              key={stage.key}
              ref={(element) => {
                rows.current[stage.index] = element;
              }}
              aria-current={isTerminal ? 'step' : undefined}
              className={cn(
                'flex items-start gap-3 rounded-xs border px-3.5 py-2.5 transition-all duration-100',
                isTerminal
                  ? 'border-[#ff5e1f] bg-[#ff5e1f]/15 shadow-sm ring-1 ring-[#ff5e1f]/40'
                  : stage.status === 'stopped'
                    ? 'border-red-500/40 bg-red-950/20'
                    : stage.status === 'passed'
                      ? 'border-emerald-500/30 bg-emerald-950/20'
                      : 'border-[#f0e3de]/10 bg-[#161514] hover:bg-[#1a1817]',
                stage.origin === 'inferred' && stage.status === 'passed' && 'border-dashed border-[#f0e3de]/20',
              )}
            >
              <span
                className={cn(
                  'num mt-0.5 w-5 shrink-0 text-xs font-mono font-bold',
                  isTerminal ? 'text-[#ff5e1f]' : stage.status === 'passed' ? 'text-emerald-400' : 'text-[#a39d99]',
                )}
              >
                {String(stage.index + 1).padStart(2, '0')}
              </span>
              <span className="mt-0.5 shrink-0">
                <StageIcon stage={stage} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'text-xs font-bold tracking-tight',
                      isTerminal ? 'text-white' : stage.status === 'skipped' ? 'text-[#e2dedb]' : 'text-white',
                    )}
                  >
                    {stage.name}
                  </span>
                  {stage.origin === 'inferred' ? (
                    <span className="text-[10px] uppercase font-mono tracking-wider text-[#a39d99] bg-[#141312] px-1.5 py-0.5 rounded-xs border border-[#f0e3de]/10">
                      inferred
                    </span>
                  ) : (
                    <span className="text-[10px] uppercase font-mono tracking-wider text-[#ff854d] bg-[#ff5e1f]/10 px-1.5 py-0.5 rounded-xs border border-[#ff5e1f]/30">
                      measured
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#a39d99] mt-0.5">{stage.description}</p>
                {stage.detail ? (
                  <p className="mono mt-1 text-xs text-[#e2dedb] bg-black/60 px-2 py-1 rounded-xs border border-[#f0e3de]/10">
                    {stage.detail}
                  </p>
                ) : null}
                {stage.outcome ? (
                  <p className={cn('mt-1 text-xs font-semibold', isTerminal ? 'text-[#ff854d]' : 'text-white')}>
                    {stage.outcome}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {!analysis ? (
        <p className="flex items-center gap-2 rounded-xs border border-dashed border-[#f0e3de]/20 bg-[#141312] px-4 py-6 text-xs text-[#a39d99]">
          <AlertTriangle aria-hidden className="size-4 text-[#ff5e1f]" />
          Send a request to trace which stage handled it.
        </p>
      ) : null}

      {analysis?.networkError ? (
        <p className="mt-2 rounded-xs border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-400">
          No response from the gateway. The request never reached a stage.
        </p>
      ) : null}
    </div>
  );
}
