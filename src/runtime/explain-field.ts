import type { CoreKit, SheetRuntime, ViewWitness } from "../contracts.js";

interface ExplainFieldSession {
  enqueue<T>(task: () => Promise<T>): Promise<T>;
  requireWitness(witness: ViewWitness): { revision: string };
  getEpoch(): number;
  loadKitOnce(): Promise<{ kit: CoreKit; client: Pick<ReturnType<CoreKit["createExperimentalDesignerClient"]>, "explainField"> }>;
  assertUsable(expected: number): void;
  afterUsable<T>(expected: number, pending: Promise<T>): Promise<T>;
  dispatch<T>(kit: CoreKit, call: () => Promise<T>): Promise<T>;
}

export function bindExplainField(session: ExplainFieldSession): SheetRuntime["explainField"] {
  return (witness, target) => session.enqueue(async () => {
    const live = session.requireWitness(witness);
    const expected = session.getEpoch();
    const { kit, client } = await session.loadKitOnce();
    session.assertUsable(expected);
    return session.afterUsable(expected, session.dispatch(kit, () => client.explainField(live.revision, target)));
  });
}
