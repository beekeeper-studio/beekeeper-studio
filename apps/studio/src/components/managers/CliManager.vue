<template>
  <cli-action-modal />
</template>

<script lang="ts">
import Vue from "vue";
import { mapMutations, mapState } from "vuex";
import Noty from "noty";
import type {
  Access,
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@beekeeperstudio/client";
import type { RequestContext } from "@beekeeperstudio/rpc";
import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import { AppEvent } from "@/common/AppEvent";
import CliActionModal from "@/components/common/modals/CliActionModal.vue";
import { escapeHtml } from "@shared/lib/tabulator";
import terminalIcon from "@coolicons/svg/line/regular/terminal.svg?raw";

export default Vue.extend({
  components: { CliActionModal },
  computed: {
    ...mapState("cli", ["reviewingAction"]),
    rendererMethods() {
      return [
        { method: "cli/requestAccess", handler: this.requestCliAccess },
        { method: "cli/confirmAction", handler: this.confirmCliAction },
        { method: "cli/activityStarted", handler: this.onCliActivityStarted },
        { method: "cli/activityEnded", handler: this.onCliActivityEnded },
      ];
    },
  },
  methods: {
    ...mapMutations("cli", [
      "setPendingApproval",
      "setReviewingAction",
      "activityStarted",
      "activityEnded",
      "focusActivity",
    ]),
    requestCliAccess(
      params: ApprovalRequester,
      context: RequestContext,
    ): Promise<Access> {
      const resolvers = Promise.withResolvers<Access>();
      this.setPendingApproval({ requester: params, resolvers });
      resolvers.promise.then(this.clearCliApproval, this.clearCliApproval);
      context.signal.addEventListener(
        "abort",
        this.cancelCliApproval.bind(this, resolvers),
        { once: true },
      );
      this.showCliApprovalNotice(params);
      return resolvers.promise;
    },
    showCliApprovalNotice(params: ApprovalRequester) {
      const clientName = escapeHtml(params.clientName);
      const iconHtml = terminalIcon.replace(
        "<svg",
        '<svg class="cli-approval-notice-icon"',
      );
      const notice = new Noty({
        text: iconHtml + `${clientName} requests access`,
        layout: "bottomRight",
        timeout: false,
        closeWith: ["button"],
        queue: "cli-approval",
        buttons: [
          Noty.button("Configure...", "btn btn-flat", this.openCliConfig),
          Noty.button("Review", "btn btn-primary", this.reviewCliApproval),
        ],
      });
      notice.show();
    },
    openCliConfig() {
      Noty.closeAll("cli-approval");
      this.trigger(AppEvent.openCliConfig);
    },
    reviewCliApproval() {
      Noty.closeAll("cli-approval");
      this.trigger(AppEvent.openCliApproval);
    },
    cancelCliApproval(resolvers: PromiseWithResolvers<Access>) {
      resolvers.reject(
        new DOMException("The request was cancelled.", "AbortError"),
      );
    },
    confirmCliAction(
      params: ActionRequest,
      context: RequestContext,
    ): Promise<ActionAnswer> {
      const resolvers = Promise.withResolvers<ActionAnswer>();
      const clientName = escapeHtml(params.clientName);
      const action = escapeHtml(params.action);
      const iconHtml = terminalIcon.replace(
        "<svg",
        '<svg class="cli-approval-notice-icon"',
      );
      let buttons: Noty.Button[];
      if (params.sql) {
        buttons = [
          Noty.button(
            "Review",
            "btn btn-primary",
            this.reviewCliAction.bind(this, params, resolvers),
          ),
        ];
      } else {
        buttons = [
          Noty.button(
            "Deny",
            "btn btn-flat",
            resolvers.resolve.bind(null, { allowed: false }),
          ),
          Noty.button(
            "Allow",
            "btn btn-primary",
            resolvers.resolve.bind(null, { allowed: true }),
          ),
        ];
      }
      const notice = new Noty({
        text:
          iconHtml +
          `<strong>${clientName}</strong> wants to <strong>${action}</strong>.`,
        layout: "bottomRight",
        timeout: false,
        closeWith: [],
        queue: "cli-action",
        buttons,
      });
      resolvers.promise.then(
        this.finishCliAction.bind(this, notice, resolvers),
      );
      context.signal.addEventListener(
        "abort",
        resolvers.resolve.bind(null, { allowed: false }),
        { once: true },
      );
      notice.show();
      return resolvers.promise;
    },
    onCliActivityStarted(entry: CliActivityStarted): void {
      this.activityStarted(entry);
    },
    onCliActivityEnded(entry: CliActivityEnded): void {
      this.activityEnded(entry);
      if (!this.$bksConfig.cliSystem.notifyRejected) {
        return;
      }
      if (!["NOT_PERMITTED", "READ_ONLY"].includes(entry.error?.code)) {
        return;
      }
      const clientName = escapeHtml(entry.clientName ?? "A CLI client");
      const message = escapeHtml(entry.error.message);
      this.$noty.warning(`<strong>${clientName}</strong>: ${message}`, {
        queue: "cli-rejected",
        allowRawHtml: true,
        buttons: [
          Noty.button("Don't show again", "btn btn-flat", (noty: Noty) => {
            noty.close();
            this.$util.send("config/writeUserValue", {
              path: "cliSystem.notifyRejected",
              value: false,
            });
          }),
          Noty.button("Review", "btn btn-primary", (noty: Noty) => {
            noty.close();
            this.focusActivity({
              clientId: entry.clientId,
              requestId: entry.requestId,
            });
            this.trigger(AppEvent.openCliActivity, {
              clientId: entry.clientId,
              clientName: entry.clientName,
            });
          }),
        ],
      });
    },
    reviewCliAction(
      params: ActionRequest,
      resolvers: PromiseWithResolvers<ActionAnswer>,
      notice: Noty,
    ) {
      notice.close();
      this.setReviewingAction({ request: params, resolvers });
      this.$modal.show("cli-action-modal");
    },
    finishCliAction(
      notice: Noty,
      resolvers: PromiseWithResolvers<ActionAnswer>,
    ) {
      notice.close();
      if (this.reviewingAction?.resolvers === resolvers) {
        this.$modal.hide("cli-action-modal");
      }
    },
    clearCliApproval() {
      Noty.closeAll("cli-approval");
      this.setPendingApproval(null);
    },
  },
});
</script>
