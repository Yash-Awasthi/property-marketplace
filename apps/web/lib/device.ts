/** In this order: Android also says Linux, an iPhone also says Mac OS, Edge also says Chrome, and Chrome says Safari. */
const SYSTEMS = ["Android", "iPhone", "iPad", "Windows", "Mac", "Linux"];
const BROWSERS = ["Edg", "Firefox", "Chrome", "Safari"];

const firstOf = (names: string[], agent: string) => names.find((name) => agent.includes(name));

export const systemName = (agent: string) => firstOf(SYSTEMS, agent);

/** Such as "Chrome, Android", or nothing for a browser that says neither. */
export const deviceName = (agent: string | null) =>
  [firstOf(BROWSERS, agent ?? "")?.replace("Edg", "Edge"), systemName(agent ?? "")].filter(Boolean).join(", ");
