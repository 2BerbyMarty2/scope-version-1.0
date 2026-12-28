import { OS_PROFILES, gpuVendor } from '../../data/osProfiles'
import { AcceleratorList, Callout, LookItUp, OsIntro, SetupSteps, type OsPanelProps } from './parts'

// The Windows interface. The graphics card's maker comes first (NVIDIA decides whether CUDA is an option),
// and the WSL 2 note sits with the setup steps.
export function WindowsPanel({ device, current, children }: OsPanelProps) {
  const profile = OS_PROFILES.windows
  const vendor = gpuVendor(device)
  const facts = device
    ? [device.os, device.gpu.name, vendor === 'nvidia' ? 'NVIDIA: CUDA is an option' : undefined, device.architecture].filter((f): f is string => !!f)
    : []

  return (
    <div className="flex flex-col gap-8">
      <OsIntro profile={profile} current={current} facts={facts} />
      <AcceleratorList profile={profile} device={device} live={current} />
      {children}
      <LookItUp profile={profile} />
      <SetupSteps profile={profile} />
      <Callout {...profile.callout} />
    </div>
  )
}
