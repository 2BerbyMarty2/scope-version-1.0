import { OS_PROFILES } from '../../data/osProfiles'
import { AcceleratorList, Callout, LookItUp, OsIntro, SetupSteps, type OsPanelProps } from './parts'

// The Linux interface. The distribution and the driver aren't readable from a browser, so this one leans
// on the commands: the look-it-up list comes before the report.
export function LinuxPanel({ device, current, children }: OsPanelProps) {
  const profile = OS_PROFILES.linux
  const facts = device
    ? [device.os, device.cpuThreads ? `${device.cpuThreads} threads` : undefined, device.gpu.name, device.architecture].filter((f): f is string => !!f)
    : []

  return (
    <div className="flex flex-col gap-8">
      <OsIntro profile={profile} current={current} facts={facts} />
      <Callout {...profile.callout} />
      <AcceleratorList profile={profile} device={device} live={current} />
      <LookItUp profile={profile} />
      {children}
      <SetupSteps profile={profile} />
    </div>
  )
}
