import { useState, type ReactNode } from 'react'
import { apiMode } from '../api'
import { fakeControls } from '../api/fake'
import { refreshHealth } from '../api/useHealth'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input, Select, Textarea } from '../components/ui/Field'
import { Logo, LogoMark } from '../components/ui/Logo'
import { HashChip } from '../components/ui/HashChip'
import { Modal } from '../components/ui/Modal'
import { NodeStatus } from '../components/ui/NodeStatus'
import { StakeLockCard } from '../components/ui/StakeLockCard'
import { StakeStatus } from '../components/ui/StakeStatus'

// Development-only page for checking components against the Figma file.
export function Kit() {
  const [open, setOpen] = useState(false)
  const [sample] = useState(() => {
    const t = Date.now()
    return { lockedAt: new Date(t - 26 * 3600_000).toISOString(), refundBy: new Date(t + 46 * 3600_000).toISOString() }
  })

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-12 px-4 py-12 sm:px-6">
      <h1 className="font-display text-h1 font-bold">UI kit</h1>

      {apiMode === 'fake' && <DemoControls />}

      <Section title="Logo">
        <div className="flex flex-wrap items-center gap-8">
          <Logo size="lg" />
          <Logo size="md" />
          <Logo size="sm" />
          <LogoMark size={48} />
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Apply with stake</Button>
          <Button variant="secondary">Withdraw application</Button>
          <Button variant="danger">Mark as spam</Button>
          <Button loading>Paying stake</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
        </div>
      </Section>

      <Section title="Stake status">
        <div className="flex flex-wrap gap-3">
          <StakeStatus state="held" />
          <StakeStatus state="refunded" />
          <StakeStatus state="spam" />
        </div>
      </Section>

      <Section title="On-chain">
        <div className="flex flex-wrap items-center gap-3">
          <NodeStatus connected />
          <NodeStatus connected={false} />
          <HashChip value="0x9f3c2e7b4d1a6c8e0b5f3a2d9e7c1b4a6f8d0e2c4b6a8f1e3d5c7b9a0e2f4a21e" />
        </div>
        <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
          <StakeLockCard
            stake={{ amount: '5', currency: 'CKB' }}
            state="held"
            paymentHash="0x9f3c2e7b4d1a6c8e0b5f3a2d9e7c1b4a6f8d0e2c4b6a8f1e3d5c7b9a0e2f4a21e"
            lockedAt={sample.lockedAt}
            refundBy={sample.refundBy}
          />
          <StakeLockCard
            stake={{ amount: '5', currency: 'CKB' }}
            state="refunded"
            paymentHash="0x4b1e7a9c2d5f8e0a3c6b9d2f5a8e1c4b7d0a3f6c9e2b5d8a1f4c7e0b3d6a9c12"
            lockedAt={sample.lockedAt}
            refundBy={sample.refundBy}
          />
        </div>
      </Section>

      <Section title="Form fields">
        <div className="grid max-w-xl gap-5">
          <Input label="Your name" placeholder="Ada" required />
          <Input label="CV link" hint="A link to a PDF or your portfolio." placeholder="https://" />
          <Input label="Email" defaultValue="ada@" error="Enter a full email address." />
          <Select
            label="Review window"
            options={[
              { value: '48', label: '48 hours' },
              { value: '72', label: '72 hours' },
            ]}
          />
          <Textarea label="Note to the employer" placeholder="Why this role?" />
        </div>
      </Section>

      <Section title="Card">
        <Card className="flex max-w-md flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-h3 font-medium">Ada</h3>
            <StakeStatus state="held" />
          </div>
          <p className="text-small text-muted">Applied for Junior frontend developer</p>
          <div className="flex items-center gap-2">
            <span className="text-small font-semibold">Stake 5 CKB</span>
            <HashChip value="0x9f3c2e7b4d1a6c8e0b5f3a2d9e7c1b4a6f8d0e2c4b6a8f1e3d5c7b9a0e2f4a21e" kind="Hash" />
          </div>
          <div className="flex gap-2">
            <Button size="sm">Accept</Button>
            <Button size="sm" variant="secondary">
              Reject
            </Button>
            <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
              Spam
            </Button>
          </div>
        </Card>
      </Section>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Mark this application as spam?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => setOpen(false)}>
              Mark as spam
            </Button>
          </>
        }
      >
        Ada's 5 CKB stake will go to the charity address and can't be returned.
      </Modal>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-h2 font-medium">{title}</h2>
      {children}
    </section>
  )
}

function DemoControls() {
  const [down, setDown] = useState(fakeControls.isFiberDown)
  return (
    <Section title="Demo API">
      <p className="max-w-2xl text-body text-muted">
        The app is running on built-in demo data. Use these to check how the interface reacts.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          variant={down ? 'primary' : 'secondary'}
          onClick={() => {
            fakeControls.setFiberDown(!down)
            setDown(!down)
            refreshHealth()
          }}
        >
          {down ? 'Bring Fiber node back' : 'Simulate Fiber node down'}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            fakeControls.reset()
            setDown(false)
            refreshHealth()
          }}
        >
          Reset demo data
        </Button>
      </div>
    </Section>
  )
}
