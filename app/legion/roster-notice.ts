type RosterCounts = { groups: number; people: number; agents: number };

/** Keep the department map visible when only its membership is empty. */
export function rosterNotice({ groups, people, agents }: RosterCounts, loading: boolean, failed: boolean) {
  if (failed || loading || people > 0) return null;
  if (agents > 0) return { inline: true, message: `${agents} 个 Agent 已显示，暂无绑定成员` };
  return { inline: groups > 0, message: '成员加入网络并在客户端绑定 Agent 后，编制会自动更新。' };
}
