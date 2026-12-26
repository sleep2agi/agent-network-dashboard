import type { PlazaAgent } from '../../lib/legion-directory';

const PAGE_SIZE = 24;

export function rosterPage(roster: PlazaAgent[], query: string, page: number, selected: string | null) {
  const term = query.toLocaleLowerCase();
  const agents = roster.filter(a => `${a.alias} ${a.node_id} ${a.owner ?? ''}`.toLocaleLowerCase().includes(term));
  const pageCount = Math.max(1, Math.ceil(agents.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const shown = agents.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const picked = shown.find(a => a.node_id === selected);
  return { agents, pageCount, currentPage, shown, picked };
}
