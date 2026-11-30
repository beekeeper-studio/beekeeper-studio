import { Module } from "vuex";
import { State as RootState } from "../index";

export type CliIconVariant = "default" | "cli" | "ai" | "bot" | "remote-control" | "lucide-bot";

interface State {
  cliIcon: CliIconVariant;
}

export const TestModule: Module<State, RootState> = {
  namespaced: true,
  state: () => ({
    cliIcon: "default",
  }),
  mutations: {
    setCliIcon(state, variant: CliIconVariant) {
      state.cliIcon = variant;
    },
  },
};
