import Vue from "vue";
import { Module } from "vuex";
import { State as RootState } from "../index";
import type { ApprovedClientSnapshot } from "@/handlers/cliServerHandlers";
import { CliError } from "@beekeeperstudio/rpc";
import type { Access } from "@beekeeperstudio/rpc";
import type { ApprovalRequester } from "@beekeeperstudio/rpc";

interface State {
  clients: ApprovedClientSnapshot[];
  pendingApproval: ApprovalRequester | null;
  approvalResolvers: PromiseWithResolvers<Access> | null;
}

export const CliModule: Module<State, RootState> = {
  namespaced: true,
  state: () => ({
    clients: [],
    pendingApproval: null,
    approvalResolvers: null,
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
    setPendingApproval(
      state,
      pending: {
        requester: ApprovalRequester;
        resolvers: PromiseWithResolvers<Access>;
      } | null,
    ) {
      state.pendingApproval = pending?.requester ?? null;
      state.approvalResolvers = pending?.resolvers ?? null;
    },
  },
  actions: {
    async loadClients(context) {
      const clients: ApprovedClientSnapshot[] = await Vue.prototype.$util.send(
        "cliServer/approvedClients"
      );
      context.commit("setClients", clients);
    },
    approvePendingApproval(context, access: Access) {
      context.state.approvalResolvers.resolve(access);
    },
    denyPendingApproval(context) {
      context.state.approvalResolvers.reject(
        new CliError("APPROVAL_DENIED", "Approval was denied."),
      );
    },
    async revokeClient(_context, id: string) {
      await Vue.prototype.$util.send("cliServer/revokeClient", { id });
    },
  },
};
