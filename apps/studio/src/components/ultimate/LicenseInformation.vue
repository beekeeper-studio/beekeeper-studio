<template>
  <div class="license-information card card-flat padding">
    <h3 class="card-title flex flex-middle">
      <span class="expand">{{ license.email }}</span>
      <a v-if="!licenseStatus.fromFile" @click.prevent="destroy" class="btn btn-danger"><i class="material-icons">delete_outline</i><span>Remove from app</span></a>
    </h3>
    <div class="card-body">
      <div class="license-state" :class="`license-state--${view.tone}`">
        <i class="material-icons">{{ view.icon }}</i>
        <span class="license-state-title">{{ view.title }}</span>
      </div>
      <table class="simple-table">
        <tr v-for="row in rows" :key="row.label">
          <td>{{ row.label }}</td>
          <td>{{ row.value }}</td>
        </tr>
      </table>
      <p v-for="(note, index) in view.notes" :key="index" class="license-state-note">
        {{ note.text }}
        <a v-if="note.link" :href="note.link.href">{{ note.link.label }}</a>
      </p>
    </div>
  </div>
</template>
<style scoped>
table.simple-table {
  width: 100%;
  border-collapse: collapse;
}

table.simple-table th,
table.simple-table td {
  padding: 0.25rem;
  padding-left: 0.5rem;
  padding-right: 0.5rem;
}

table.simple-table tr:nth-child(odd) {
  background-color: var(--bg-subtle-a);
  /* Light darkening for odd rows */
}

table.simple-table td:nth-child(2) {
  text-align: right;
}

table.simple-table th {
  text-align: left;
}
.card {
  background: var(--bg-subtle-a);
}

.license-state {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-contrast);
}

.license-state .material-icons {
  font-size: 20px;
}

.license-state--success .material-icons {
  color: var(--success-text);
}

.license-state--info .material-icons {
  color: var(--info-text);
}

.license-state--warning .material-icons {
  color: var(--warning-text);
}

.license-state--danger .material-icons {
  color: var(--danger-text);
}

.license-state-note {
  margin: 0.75rem 0 0;
  font-size: 0.85rem;
  font-weight: normal;
  line-height: 1.5;
  color: var(--text);
}

.license-state-note a {
  text-decoration: underline;
}
</style>
<script lang="ts">
import Vue from 'vue'
import { licenseTerms, LicenseTerms } from '@/lib/license'
import { coveredReleaseUrl } from '@/lib/lifetimeVersion'

const LIFETIME_DOCS = 'https://docs.beekeeperstudio.io/purchasing/purchasing-a-license/#lifetime-access'
const LICENSE_FILE_DOCS = 'https://docs.beekeeperstudio.io/purchasing/license-types/'

type Row = { label: string, value: string }
type Link = { label: string, href: string }
/** A paragraph under the table. The link follows the text, or stands alone when there is none. */
type Note = { text: string, link?: Link }

type Kind =
  | 'subscribed'
  | 'endingWithLifetime'
  | 'endingWithoutLifetime'
  | 'lifetime'
  | 'lifetimeNotCovered'
  | 'expired'
  | 'notRecognized'
  | 'unverified'
  | 'fileEnding'
  | 'fileExpired'

/** What the card says for one state of the license. */
interface View {
  tone: 'success' | 'info' | 'warning' | 'danger'
  icon: string
  title: string
  rows: Row[]
  notes: Note[]
}

function learnMore(href: string): Link {
  return { label: 'Learn more', href }
}

// A link that stands alone under the table says where it goes.
const ABOUT_LIFETIME: Note = { text: '', link: { label: 'How lifetime access works', href: LIFETIME_DOCS } }
const ABOUT_LICENSE_FILES: Note = { text: '', link: { label: 'About offline license files', href: LICENSE_FILE_DOCS } }

/**
 * The state of the registered license, in the license dialog: what it
 * includes today, until when, and what is left once it ends.
 *
 * A subscription and its lifetime access are two different things, and the
 * license's raw dates don't show which one applies: the server sends 2099
 * for "no end date", which used to be printed as "Software updates until
 * 1/1/2099". licenseTerms() turns the dates into a phase, and each phase
 * (and a few special cases of it) gets its own wording here.
 */
export default Vue.extend({
  props: {
    license: { type: Object, required: true },
    licenseStatus: { type: Object, required: true },
    /**
     * The license server has answered for this license since the app
     * started, so its dates are the server's own.
     */
    confirmed: { type: Boolean, default: false },
  },
  computed: {
    terms(): LicenseTerms {
      return licenseTerms(this.license)
    },
    appVersion(): string {
      return this.$config?.appVersion ?? ''
    },
    /** "5.2.3": the last release a lifetime license covers, when the server has named one. */
    coveredVersion(): string | null {
      return this.license.maxAllowedAppRelease?.tagName?.replace(/^v/, '') ?? null
    },
    kind(): Kind {
      const { phase, keepsVersions, endsTogether } = this.terms
      const fromFile = !!this.licenseStatus.fromFile
      if (phase === 'expired') {
        if (fromFile) return 'fileExpired'
        if (this.license.invalidatedAt) return 'notRecognized'
        // A failed license check locks the license too: it stamps validUntil
        // with the time of the check and leaves supportUntil alone. So dates
        // that differ, on a license the server has not just answered for,
        // say the check failed, not that the subscription ended.
        return endsTogether || this.confirmed ? 'expired' : 'unverified'
      }
      if (phase === 'lifetime') {
        return this.licenseStatus.isCommunity ? 'lifetimeNotCovered' : 'lifetime'
      }
      if (phase === 'ending') {
        if (fromFile) return 'fileEnding'
        return keepsVersions ? 'endingWithLifetime' : 'endingWithoutLifetime'
      }
      return 'subscribed'
    },
    /**
     * The "Paid features" row of a license that unlocks nothing. A trial that
     * is still running beside it keeps the app unlocked (keysToStatus goes by
     * whichever license lasts longest), so "Locked" would be wrong then.
     */
    lockedRow(): Row {
      const onTrial = this.licenseStatus.isTrial && this.licenseStatus.isUltimate
      return { label: 'Paid features', value: onTrial ? 'Unlocked by the free trial' : 'Locked' }
    },
    view(): View {
      const { updatesEnd, accessEnd } = this.terms
      const end = this.formatDate(updatesEnd)
      // Lifetime access lasts forever unless the license carries a later end
      // date of its own, which only a license set up by hand does.
      const kept = accessEnd ? `Access until ${this.formatDate(accessEnd)}` : 'Lifetime access'
      const keptFor = accessEnd ? 'access' : 'lifetime access'
      const keptUntil = accessEnd ? `, until ${this.formatDate(accessEnd)}` : ''
      const unlockedEverywhere = { label: 'Paid features', value: 'Unlocked in every version' }

      switch (this.kind) {
        case 'subscribed':
          return {
            tone: 'success',
            icon: 'check_circle',
            title: 'Subscription active',
            rows: [
              { label: 'Software updates', value: 'While the subscription is active' },
              unlockedEverywhere,
              { label: 'Cloud workspaces', value: 'While the subscription is active' },
            ],
            notes: [ABOUT_LIFETIME],
          }
        case 'endingWithLifetime':
          return {
            tone: 'warning',
            icon: 'event',
            title: `Subscription ends on ${end}`,
            rows: [
              { label: 'Software updates', value: `Until ${end}` },
              unlockedEverywhere,
              { label: 'Cloud workspaces', value: `Until ${end}` },
              { label: 'After the subscription ends', value: kept },
            ],
            notes: [{
              text: `After your subscription ends you will have ${keptFor} to all versions released before ${end}${keptUntil}.`,
              link: learnMore(LIFETIME_DOCS),
            }],
          }
        case 'endingWithoutLifetime':
          return {
            tone: 'warning',
            icon: 'event',
            title: `Subscription ends on ${end}`,
            rows: [
              { label: 'Software updates', value: `Until ${end}` },
              unlockedEverywhere,
              { label: 'Cloud workspaces', value: `Until ${end}` },
              { label: 'After the subscription ends', value: 'No paid features' },
            ],
            notes: [{
              text: 'After your subscription ends you will lose access to paid features.',
              link: learnMore(LIFETIME_DOCS),
            }],
          }
        case 'fileEnding':
          return {
            tone: 'success',
            icon: 'check_circle',
            title: `License file valid until ${end}`,
            rows: [
              { label: 'Software updates', value: `Until ${end}` },
              unlockedEverywhere,
            ],
            notes: [ABOUT_LICENSE_FILES],
          }
        case 'lifetime':
        case 'lifetimeNotCovered': {
          const covered = this.kind === 'lifetime'
          const rows = [
            { label: 'Software updates', value: `Ended ${end}` },
            {
              label: 'Paid features',
              value: this.coveredVersion
                ? `Unlocked in version ${this.coveredVersion} and earlier`
                : `Unlocked in versions released by ${end}`,
            },
            {
              label: this.appVersion ? `This version (${this.appVersion})` : 'This version',
              value: covered ? 'Covered' : 'Not covered',
            },
            { label: 'Cloud workspaces', value: 'Need an active subscription' },
          ]
          if (covered) {
            return {
              tone: 'info',
              icon: 'all_inclusive',
              title: kept,
              rows,
              notes: [{
                text: `You have ${keptFor} to any app version released before ${end}${keptUntil}.`,
                link: learnMore(LIFETIME_DOCS),
              }],
            }
          }
          const thisVersion = this.appVersion ? ` (${this.appVersion})` : ''
          return {
            tone: 'warning',
            icon: 'update',
            title: `${kept}, but this version isn't covered`,
            rows,
            notes: [
              {
                text: `Your subscription ended on ${end}. You have ${keptFor} to any version of Beekeeper Studio released before ${end}${keptUntil}.`,
                link: learnMore(LIFETIME_DOCS),
              },
              {
                text: `This version of Beekeeper Studio${thisVersion} was released after that, so you do not have access to paid features.`,
                link: this.coveredVersion
                  ? {
                    label: `Downgrade to version ${this.coveredVersion}`,
                    href: coveredReleaseUrl(this.license.maxAllowedAppRelease.tagName),
                  }
                  : undefined,
              },
            ],
          }
        }
        case 'expired':
          return {
            tone: 'danger',
            icon: 'error_outline',
            title: 'License expired',
            rows: [
              { label: 'Software updates', value: `Ended ${end}` },
              this.lockedRow,
            ],
            notes: [ABOUT_LIFETIME],
          }
        case 'notRecognized':
          return {
            tone: 'danger',
            icon: 'error_outline',
            title: 'License key not recognized',
            rows: [
              this.lockedRow,
              // every failed check stamps this again, so it is the last
              // check, not the day the key stopped working
              { label: 'Last checked', value: this.formatDate(this.license.invalidatedAt) },
            ],
            notes: [],
          }
        case 'unverified':
          return {
            tone: 'danger',
            icon: 'error_outline',
            title: 'License could not be verified',
            rows: [
              this.lockedRow,
            ],
            notes: [],
          }
        case 'fileExpired':
          return {
            tone: 'danger',
            icon: 'error_outline',
            title: 'License file expired',
            rows: [
              { label: 'Software updates', value: `Ended ${end}` },
              { label: 'Paid features', value: 'Locked' },
            ],
            notes: [{
              text: `This file was valid until ${end}, so paid features are locked. Download a new file from the license dashboard and replace this one, or delete the file to use a license key instead.`,
              link: learnMore(LICENSE_FILE_DOCS),
            }],
          }
        default: {
          // every Kind has a case above, and a new one fails to compile here
          const unhandled: never = this.kind
          throw new Error(`No license card for state: ${unhandled}`)
        }
      }
    },
    rows(): Row[] {
      const fromFile = !!this.licenseStatus.fromFile
      const rows: Row[] = [
        { label: 'License type', value: fromFile ? 'Offline license file' : 'Online license' },
      ]
      if (fromFile) rows.push({ label: 'File path', value: this.licenseStatus.filePath })
      return rows.concat(this.view.rows)
    },
  },
  methods: {
    /** "March 10, 2027", in the user's locale. */
    formatDate(date: Date | string | null | undefined): string {
      if (!date) return ''
      return new Date(date).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    },
    async destroy() {
      await this.$store.dispatch('licenses/remove', this.license)
    }
  }

})
</script>
