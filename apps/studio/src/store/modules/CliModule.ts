import Vue from "vue";
import { Module } from "vuex";
import { State as RootState } from "../index";
import type { ApprovedClientSnapshot } from "@/handlers/cliServerHandlers";

interface State {
  clients: ApprovedClientSnapshot[];
}

export const CliModule: Module<State, RootState> = {
  namespaced: true,
  state: () => ({
    clients: [],
  }),
  getters: {
    approved(state) {
      return state.clients.length > 0;
    },
  },
  mutations: {
    setClients(state, clients: ApprovedClientSnapshot[]) {
      state.clients = clients;
    },
  },
  actions: {
    async loadClients(context) {
      const clients: ApprovedClientSnapshot[] = await Vue.prototype.$util.send(
        "cliServer/approvedClients"
      );
      context.commit("setClients", clients);
    },
    async revokeClient(_context, id: string) {
      await Vue.prototype.$util.send("cliServer/revokeClient", { id });
    },
  },
};
