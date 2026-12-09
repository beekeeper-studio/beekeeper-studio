import Vue from "vue";
import { Module } from "vuex";
import { State as RootState } from "../index";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";
import { CliError } from "@beekeeperstudio/rpc";
import type { Access } from "@beekeeperstudio/rpc";
import type {
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@beekeeperstudio/rpc";

interface ReviewingAction {
  request: ActionRequest;
  resolvers: PromiseWithResolvers<ActionAnswer>;
}

interface State {
  clients: ApprovedClientSnapshot[];
  pendingApproval: ApprovalRequester | null;
  approvalResolvers: PromiseWithResolvers<Access> | null;
  reviewingAction: ReviewingAction | null;
}

export const CliModule: Module<State, RootState> = {
  namespaced: true,
  state: () => ({
    clients: [],
    pendingApproval: null,
    approvalResolvers: null,
    reviewingAction: null,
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
    setReviewingAction(state, action: ReviewingAction | null) {
      state.reviewingAction = action;
    },
  },
  actions: {
    async loadClients(context) {
      const clients: ApprovedClientSnapshot[] = await Vue.prototype.$util.send(
        "cliServer/approvedClients"
      );
      context.commit("setClients", clients);
    },
    async approvePending(
      context,
      approval: { access: Access; preset: string },
    ) {
      context.state.approvalResolvers.resolve(approval.access);
      await context.dispatch(
        "settings/save",
        { key: "cliApprovalPreset", value: approval.preset },
        { root: true },
      );
    },
    denyPending(context) {
      context.state.approvalResolvers.reject(
        new CliError("APPROVAL_DENIED", "Approval was denied."),
      );
    },
    allowReviewingAction(context) {
      context.state.reviewingAction.resolvers.resolve({ allowed: true });
    },
    runEditedReviewingAction(context, sql: string) {
      context.state.reviewingAction.resolvers.resolve({
        allowed: true,
        editedSql: sql,
      });
    },
    denyReviewingAction(context) {
      context.state.reviewingAction.resolvers.resolve({ allowed: false });
    },
    async revokeClient(_context, token: string) {
      await Vue.prototype.$util.send("cliServer/revokeClient", { token });
    },
  },
};
