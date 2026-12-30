export interface AiBinding { run(model: string, input: Record<string, unknown>): Promise<unknown> }

/** The Workers AI binding: normally passed in as `env`; otherwise read from the Workers runtime module. */
export async function findAiBinding(env: unknown): Promise<AiBinding | null> {
  const direct = (env as { AI?: AiBinding } | null)?.AI;
  if (direct) return direct;
  try {
    const name = "cloudflare:workers"; // kept in a variable so the bundler does not try to resolve it
    const mod = (await import(/* @vite-ignore */ name)) as { env?: { AI?: AiBinding } };
    return mod.env?.AI ?? null;
  } catch {
    return null;
  }
}
