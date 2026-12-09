import { describe, expect, it } from 'vitest'

import {
  AnalyticsEncryptionLevel,
  AnalyticsLinkType,
  CouchbaseRemoteAnalyticsLink,
} from '../../../lib/couchbase'

describe('#couchbase remote analytics link', () => {
  it('sends the username it is given', () => {
    const link = new CouchbaseRemoteAnalyticsLink({
      linkType: AnalyticsLinkType.CouchbaseRemote,
      dataverse: 'scope',
      name: 'link',
      hostname: 'remote.example.com',
      encryption: { encryptionLevel: AnalyticsEncryptionLevel.None },
      username: 'remote-user',
      password: 'secret',
    })

    const cppData = CouchbaseRemoteAnalyticsLink._toCppData(link)

    expect(cppData.username).toBe('remote-user')
    expect(cppData.hostname).toBe('remote.example.com')
  })
})
