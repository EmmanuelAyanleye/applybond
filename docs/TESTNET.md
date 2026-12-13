# Every path on CKB testnet

All six ways a stake can end were run on 12 December 2026 through the web app, against the real server and official Fiber nodes (`fnn` v0.10.1) on CKB testnet.

The setup:
- The employer used the site in one browser.
- Each applicant used their own browser, and paid the hold invoice from a separate Fiber node, the way a real wallet would.
- Stakes were 5 CKB.

| Path | What happened | Payment hash | Invoice on the board's node |
| --- | --- | --- | --- |
| Accept | Employer accepted; the tracker says "You're through to the next step" | `0xaca4c6b89fdba9b36a7d774aa508cab407c22e4666d3f641930493cc4ef35def` | Cancelled (stake returned) |
| Reject | Employer rejected with a note; the tracker shows the note | `0xaf8317d308ee6e350d7ceb6d58d962c512d0dacd459cbd59675c0a649fae2604` | Cancelled (stake returned) |
| Withdraw | Applicant withdrew from their tracker | `0x8b1caf4cba1fa78b133615bba81343e036a75f7a60f2875e3e9a216d5b348044` | Cancelled (stake returned) |
| Expiry | Nobody decided; the server's watcher refunded it at the deadline | `0xd21fd2b0854a352cfe537454bdd216e524be7a46975a58bc2d244b9eceaf0c5e` | Cancelled (stake returned) |
| Close | Employer closed the job with a paid application waiting | `0x07d0c514619e5faedb5fb01671dff13adf349db8332e7a25e2faa3b690ddbbc1` | Cancelled (stake returned) |
| Spam | Employer marked it as spam; it appears in the public spam log | `0x55c55ec023332525d55604cd798fce854e2dda2b30b235855327cd9612d0904f` | Paid (stake kept for charity) |

**The money.** Across the six paths, the applicant's node went from 758 to 753 CKB and the board's node from 142 to 147 CKB. Exactly one stake moved, the spam one. The other five came back to the shannon.

**One shortcut.** The shortest review window is 24 hours. For the expiry path, the deadline was moved into the past in the database, and the server's own watcher did the rest: it cancelled the hold on Fiber within its 15-second cycle.

**The charity transfer.** The spam stake here is 5 CKB, below the 61 CKB a CKB transfer needs, so it waits for more. The forwarder's on-chain transfer was checked separately with a 61 CKB stake, in [`0x70910d28…e448`](https://testnet.explorer.nervos.org/transaction/0x70910d286c7cad096e5c7375e8e801374e81ca37b2853154ef00770e6a54e448). `fiber/check-watchers.ts` (from I3) repeats that check.
