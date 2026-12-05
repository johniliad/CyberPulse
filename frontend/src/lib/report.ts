import type { DomainResult } from './model';

export type DomainStatus = 'gap' | 'watch' | 'strength' | 'not_applicable' | 'insufficient_evidence';
export const STATUS_LABELS: Record<DomainStatus, string> = {
  gap: 'Gap',
  watch: 'Watch',
  strength: 'Strength',
  not_applicable: 'Not applicable',
  insufficient_evidence: 'Insufficient evidence',
};

export function domainStatus(domain: DomainResult): DomainStatus {
  if (!domain.applicable || domain.score === null) return 'not_applicable';
  if (domain.is_gap) return 'gap';
  if (domain.is_strength) return 'strength';
  return 'watch';
}

export function portfolio(domains: DomainResult[]) {
  const counts = { gap: 0, watch: 0, strength: 0, not_applicable: 0, insufficient_evidence: 0 };
  for (const domain of domains) counts[domainStatus(domain)] += 1;
  return { counts, applicable: counts.gap + counts.watch + counts.strength };
}

export function sortDomains(domains: DomainResult[], sort: 'score' | 'name' | 'code', descending = false): DomainResult[] {
  return [...domains].sort((a, b) => {
    if (sort === 'score' && (a.score === null || b.score === null)) {
      if (a.score === null && b.score !== null) return 1;
      if (b.score === null && a.score !== null) return -1;
    }
    const diff = sort === 'name'
      ? a.name.localeCompare(b.name)
      : sort === 'code'
        ? Number(a.code) - Number(b.code)
        : (a.score ?? 0) - (b.score ?? 0);
    return (descending ? -diff : diff) || Number(a.code) - Number(b.code);
  });
}

export function statusColor(status: DomainStatus): string {
  if (status === 'gap') return '#a32d2d';
  if (status === 'strength') return '#286c55';
  if (status === 'watch') return '#9a6100';
  if (status === 'insufficient_evidence') return '#6c5b7b';
  return '#9fb0b7';
}
