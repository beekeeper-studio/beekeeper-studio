import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import Vue from 'vue'
import Vuex from 'vuex'
import OracleForm from '@/components/connection/OracleForm.vue'

Vue.use(Vuex)

function mountForm(connectionString = '') {
  const store = new Vuex.Store({
    modules: { settings: { namespaced: true, state: { settings: {} } } },
  })
  const config = Vue.observable({
    connectionType: 'oracle', username: '', password: '',
    options: { connectionMethod: 'connectionString', connectionString },
  })
  const wrapper = mount(OracleForm, {
    store,
    propsData: { config },
    stubs: { SettingsInput: true, CommonServerInputs: true, CommonAdvanced: true },
    mocks: { $config: { oracleSupported: true, oracleInstantClientSupported: true, isLinux: false } },
  } as any)
  return { wrapper, config }
}

const textarea = (wrapper: any) => wrapper.find('textarea[name="connectionString"]')
const toggle = (wrapper: any) => wrapper.find('.connection-string-toggle')

function paste(wrapper: any, text: string) {
  const event: any = new Event('paste', { bubbles: true, cancelable: true })
  event.clipboardData = { getData: () => text }
  textarea(wrapper).element.dispatchEvent(event)
  return event
}

describe('OracleForm connection string', () => {
  // A pasted SQL*Plus string would otherwise leave the password in a plain-text field that
  // is stored unencrypted; the Password field is masked and encrypted.
  it('moves pasted credentials into the User and Password fields', async () => {
    const { wrapper, config } = mountForm()

    const event = paste(wrapper, 'scott/tiger@dbhost:1521/ORCL')
    await Vue.nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(config.options.connectionString).toBe('dbhost:1521/ORCL')
    expect(config.username).toBe('scott')
    expect(config.password).toBe('tiger')
    expect(textarea(wrapper).element.value).toBe('dbhost:1521/ORCL')
    wrapper.destroy()
  })

  it('lets a paste without credentials through untouched', async () => {
    const { wrapper, config } = mountForm()

    const event = paste(wrapper, 'MYALIAS')

    expect(event.defaultPrevented).toBe(false)
    expect(config.username).toBe('')
    wrapper.destroy()
  })

  it('shows the connection string by default and hides it with the eye button', async () => {
    const { wrapper } = mountForm('dbhost:1521/ORCL')
    expect(textarea(wrapper).classes()).not.toContain('masked')

    await toggle(wrapper).trigger('click')
    expect(textarea(wrapper).classes()).toContain('masked')

    await toggle(wrapper).trigger('click')
    expect(textarea(wrapper).classes()).not.toContain('masked')
    wrapper.destroy()
  })

  it('starts hidden when a saved connection string holds a password', () => {
    const { wrapper } = mountForm('scott/tiger@dbhost:1521/ORCL')
    expect(textarea(wrapper).classes()).toContain('masked')
    wrapper.destroy()
  })
})
