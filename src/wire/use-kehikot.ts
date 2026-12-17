import { useHost, type Host as ProtocolHost } from 'kehikot-module-protocol/client/react'

import { ID } from '../../manifest.ts'

/** What the screen needs from the host. A plain object, so a screen renders in a test without a host. */
export type Host = Pick<ProtocolHost, 'where' | 'projectPath' | 'context' | 'visible' | 'point'>

export const useKehikot = (): Host => useHost(ID)
