import { createContext, useContext } from "react";

/**
 * The few strings the UI parts need themselves. `FallbackProps` has no label for its retry
 * button, so the renderer can provide it (`messages.retry`) through `UiMessagesProvider`;
 * without a provider the English default is used.
 */
export interface UiMessages {
  retry: string;
}

export const DEFAULT_UI_MESSAGES: UiMessages = { retry: "Retry" };

const UiMessagesContext = createContext<UiMessages>(DEFAULT_UI_MESSAGES);

export const UiMessagesProvider = UiMessagesContext.Provider;

export function useUiMessages(): UiMessages {
  return useContext(UiMessagesContext);
}
