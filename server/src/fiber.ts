// What the API needs from a Fiber node. The real client (JSON-RPC to fnn) arrives with the integration work;
// until then the server reports the node as not connected, and nothing that moves a stake can run.
export type FiberClient = {
  status(): Promise<{ connected: boolean; nodeId: string | null }>
}

export const noFiberNode: FiberClient = {
  status: async () => ({ connected: false, nodeId: null }),
}
