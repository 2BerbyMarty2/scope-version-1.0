import { OS_PROFILES, gpuVendor } from '../../data/osProfiles'
import { AcceleratorList, Callout, LookItUp, OsIntro, SetupSteps, type OsPanelProps } from './parts'

// The macOS interface. Apple silicon and unified memory come first, since they decide what a Mac can run.
export function MacOsPanel({ device, current, children }: OsPanelProps) {
  const profile = OS_PROFILES.macos
  const vendor = gpuVendor(device)
  const facts = device
    ? [device.os, device.architecture, vendor === 'apple' ? 'Apple silicon' : 'Not Apple silicon', device.gpu.name].filter((f): f is string => !!f)
    : []

  return (
    <div className="flex flex-col gap-8">
      <OsIntro profile={profile} current={current} facts={facts} />
      <Callout {...profile.callout} />
      <AcceleratorList profile={profile} device={device} live={current} />
      {children}
      <LookItUp profile={profile} />
      <SetupSteps profile={profile} />
    </div>
  )
}
