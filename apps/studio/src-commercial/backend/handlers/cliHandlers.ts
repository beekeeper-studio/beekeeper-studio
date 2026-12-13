import { which } from "@/lib/which";

export interface ICliHandlers {
  'cli/which': ({ toolName }: { toolName: string }) => Promise<string>,
}

export const CliHandlers: ICliHandlers = {
  'cli/which': async function({ toolName }: { toolName: string }) {
    return which(toolName);
  },
}
