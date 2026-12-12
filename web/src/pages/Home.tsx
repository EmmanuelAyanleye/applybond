import { Audiences } from '../components/landing/Audiences'
import { Faq } from '../components/landing/Faq'
import { FinalCta } from '../components/landing/FinalCta'
import { Hero } from '../components/landing/Hero'
import { HowItWorks } from '../components/landing/HowItWorks'
import { Problem } from '../components/landing/Problem'
import { StakeSimulator } from '../components/landing/StakeSimulator'
import { Transparency } from '../components/landing/Transparency'
import { WhyFiber } from '../components/landing/WhyFiber'

export function Home() {
  return (
    <>
      <Hero />
      <Problem />
      <HowItWorks />
      <StakeSimulator />
      <Audiences />
      <WhyFiber />
      <Transparency />
      <Faq />
      <FinalCta />
    </>
  )
}
