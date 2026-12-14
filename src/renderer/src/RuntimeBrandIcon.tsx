import type { AgentRuntimeProvider } from "../../shared/runtime-selection-contracts";
import goodbuddyMarkDark from "./assets/goodbuddy-mark-dark.png";
import goodbuddyMarkLight from "./assets/goodbuddy-mark-light.png";
import "./runtime-brand-icon.css";

/*
 * Official marks of the Agent Runtimes, used only to identify which Runtime runs
 * a conversation. Path data is copied from each project's published assets
 * (2026-12-14) and bundled, so nothing is fetched at runtime:
 * - OpenCode: https://opencode.ai/brand (logo-transparent light/dark). Shown at
 *   16x20, the brand minimum, on whole pixels, without recolouring.
 * - Continue: the mark from https://continue.dev/continue-logo-black.svg. Continue
 *   publishes no dark variant, so dark themes use the same shape in light ink.
 * - DeepSeek Harness: https://deepseek-harness.github.io/deepseek-harness/favicon.svg
 * - Pi: https://pi.dev/logo-auto.svg, cropped to the mark.
 * - Direct model: GoodBuddy's own G mark, cut from the app icon
 *   (assets/goodbuddy-{light,dark}.png) without its tile background.
 */

export function RuntimeBrandIcon({ provider }: { provider: AgentRuntimeProvider }) {
  switch (provider) {
    case "model":
      return (
        <span
          aria-hidden="true"
          className="runtime-brand-icon runtime-brand-icon--model"
          data-runtime-icon="model"
        >
          <img alt="" className="runtime-brand-icon__goodbuddy-light" draggable={false} height={16} src={goodbuddyMarkLight} width={16} />
          <img alt="" className="runtime-brand-icon__goodbuddy-dark" draggable={false} height={16} src={goodbuddyMarkDark} width={16} />
        </span>
      );
    case "opencode":
      return (
        <svg
          aria-hidden="true"
          className="runtime-brand-icon runtime-brand-icon--opencode"
          data-runtime-icon="opencode"
          focusable="false"
          height="20"
          viewBox="0 0 240 300"
          width="16"
        >
          <path className="runtime-brand-icon__opencode-inner" d="M180 240H60V120H180V240Z" />
          <path className="runtime-brand-icon__opencode-ink" d="M180 60H60V240H180V60ZM240 300H0V0H240V300Z" />
        </svg>
      );
    case "continue":
      return (
        <svg
          aria-hidden="true"
          className="runtime-brand-icon runtime-brand-icon--continue"
          data-runtime-icon="continue"
          focusable="false"
          height="16"
          viewBox="28.3 26.65 50 50"
          width="16"
        >
          <path
            className="runtime-brand-icon__continue-ink"
            d="M68.6,34.7l-2.7,4.7l6.8,11.9c0.1,0.1,0.1,0.2,0.1,0.3s0,0.2-0.1,0.3l-6.8,11.9l2.7,4.7l9.7-16.9L68.6,34.7L68.6,34.7z M64.9,38.8l2.7-4.7h-5.4l-2.7,4.7H64.9L64.9,38.8z M59.4,40l6.3,11h5.4l-6.3-11H59.4z M64.9,63.1l6.3-11h-5.4l-6.3,11H64.9z M59.4,64.4l2.7,4.7h5.4l-2.7-4.7H59.4L59.4,64.4z M41.1,70.2c-0.1,0-0.2,0-0.3-0.1s-0.2-0.1-0.2-0.2L33.7,58h-5.4L38,74.9h19.5l-2.7-4.7H41.1L41.1,70.2z M55.8,69.6l2.7,4.7l2.7-4.7l-2.7-4.7L55.8,69.6L55.8,69.6z M57.5,64.3H44.8L42.1,69h12.6L57.5,64.3z M43.8,63.7l-6.3-11l-2.7,4.7l6.3,11C41.1,68.4,43.8,63.7,43.8,63.7z M28.3,56.8h5.4l2.7-4.7H31C31,52.1,28.3,56.8,28.3,56.8z M40.5,33.3c0-0.1,0.1-0.2,0.2-0.2c0.1,0,0.2-0.1,0.3-0.1h13.7l2.7-4.7H38l-9.7,16.9h5.4L40.5,33.3L40.5,33.3z M36.4,51.1l-2.7-4.7h-5.4l2.7,4.7C31,51.1,36.4,51.1,36.4,51.1z M41,34.8l-6.3,11l2.7,4.7l6.3-11L41,34.8z M54.8,34.2H42.1l2.7,4.7h12.7L54.8,34.2z M58.5,38.3l2.7-4.7l-2.7-4.7l-2.7,4.7L58.5,38.3z"
          />
        </svg>
      );
    case "deepseek-harness":
      return (
        <svg
          aria-hidden="true"
          className="runtime-brand-icon runtime-brand-icon--deepseek-harness"
          data-runtime-icon="deepseek-harness"
          focusable="false"
          height="16"
          viewBox="0 0 50 50"
          width="16"
        >
          <path
            d="M48.8354 10.0479C48.3232 9.79199 48.1025 10.2798 47.8032 10.5278C47.7007 10.6079 47.6143 10.7119 47.5273 10.8076C46.7793 11.624 45.9048 12.1597 44.7622 12.0957C43.0923 12 41.666 12.5356 40.4058 13.8398C40.1377 12.2319 39.2476 11.272 37.8926 10.6558C37.1836 10.3359 36.4668 10.0156 35.9702 9.31982C35.6235 8.82373 35.5293 8.27197 35.356 7.72754C35.2456 7.3999 35.1353 7.06396 34.7651 7.00781C34.3633 6.94385 34.2056 7.2876 34.0479 7.57568C33.418 8.75195 33.1733 10.0479 33.1973 11.3599C33.2524 14.312 34.4736 16.6641 36.8999 18.3359C37.1758 18.5278 37.2466 18.7197 37.1597 19C36.9946 19.5757 36.7974 20.1357 36.624 20.7119C36.5137 21.0801 36.3486 21.1597 35.9624 21C34.6309 20.4321 33.481 19.5918 32.4644 18.5757C30.7393 16.8721 29.1792 14.9917 27.2334 13.52C26.7764 13.1758 26.3193 12.856 25.8467 12.5518C23.8618 10.584 26.1069 8.96777 26.627 8.77588C27.1704 8.57568 26.8159 7.8877 25.0591 7.896C23.3022 7.90381 21.6953 8.50391 19.647 9.30371C19.3477 9.42383 19.0322 9.51172 18.7095 9.58398C16.8501 9.22363 14.9199 9.14355 12.9033 9.37598C9.10596 9.80762 6.07275 11.6396 3.84326 14.7681C1.16455 18.5278 0.53418 22.7998 1.30664 27.2559C2.11768 31.9521 4.46582 35.8398 8.07373 38.8799C11.8159 42.0322 16.1255 43.5762 21.041 43.2803C24.0269 43.104 27.3516 42.6963 31.1016 39.4561C32.0469 39.936 33.0396 40.1279 34.686 40.272C35.9546 40.3921 37.1758 40.208 38.1211 40.0078C39.6021 39.688 39.4995 38.2881 38.9639 38.0322C34.623 35.9678 35.5762 36.8081 34.71 36.1279C36.9155 33.4639 40.2402 30.6958 41.54 21.728C41.6426 21.0161 41.5557 20.5679 41.54 19.9917C41.5322 19.6396 41.6108 19.5039 42.0049 19.4639C43.0923 19.3359 44.1479 19.0317 45.1167 18.4878C47.9292 16.9199 49.064 14.3438 49.3315 11.2559C49.3711 10.7837 49.3237 10.2959 48.8354 10.0479ZM24.3262 37.8398C20.1196 34.4639 18.0791 33.3521 17.2358 33.3999C16.4482 33.4482 16.5898 34.3682 16.7632 34.9678C16.9443 35.5601 17.1812 35.9683 17.5117 36.4878C17.7402 36.832 17.8979 37.3442 17.2832 37.728C15.9282 38.584 13.5728 37.4399 13.4624 37.3838C10.7207 35.7358 8.42822 33.5601 6.81348 30.584C5.25342 27.7197 4.34766 24.6479 4.19775 21.3677C4.1582 20.5757 4.38672 20.2959 5.15869 20.1519C6.17529 19.96 7.22314 19.9199 8.23926 20.0718C12.5327 20.7119 16.1885 22.6719 19.2529 25.7759C21.002 27.5439 22.3252 29.6558 23.6885 31.7202C25.1377 33.9121 26.6978 36 28.6831 37.7119C29.3843 38.312 29.9434 38.7681 30.479 39.104C28.8643 39.2881 26.1699 39.3281 24.3262 37.8398ZM26.3433 24.6001C26.3433 24.248 26.6191 23.9678 26.9658 23.9678C27.0444 23.9678 27.1152 23.9839 27.1782 24.0078C27.2651 24.04 27.3438 24.0879 27.4067 24.1602C27.5171 24.272 27.5801 24.4321 27.5801 24.6001C27.5801 24.9521 27.3042 25.2319 26.9575 25.2319C26.6108 25.2319 26.3433 24.9521 26.3433 24.6001ZM32.6064 27.8799C32.2046 28.0479 31.8027 28.1919 31.4165 28.208C30.8179 28.2397 30.1641 27.9922 29.8096 27.688C29.2583 27.2158 28.8643 26.9521 28.6987 26.1279C28.6279 25.7759 28.6675 25.2319 28.7305 24.9199C28.8721 24.248 28.7144 23.8159 28.2495 23.4238C27.8716 23.104 27.3911 23.0161 26.8633 23.0161C26.666 23.0161 26.4849 22.9277 26.3511 22.856C26.1304 22.7441 25.9492 22.4639 26.1226 22.1201C26.1777 22.0078 26.4458 21.7358 26.5088 21.688C27.2256 21.272 28.0527 21.4077 28.8169 21.7197C29.5259 22.0161 30.0615 22.5601 30.834 23.3281C31.6216 24.2559 31.7632 24.5117 32.2124 25.208C32.5669 25.752 32.8901 26.312 33.1104 26.9521C33.2446 27.3521 33.0713 27.6802 32.6064 27.8799Z"
            fill="#4D6BFE"
          />
        </svg>
      );
    case "pi":
      return (
        <svg
          aria-hidden="true"
          className="runtime-brand-icon runtime-brand-icon--pi"
          data-runtime-icon="pi"
          focusable="false"
          height="16"
          viewBox="165.29 165.29 469.43 469.43"
          width="16"
        >
          <path d="M165.29 165.29H517.36V400H400V282.65H165.29Z" fill="#F09082" />
          <path d="M165.29 282.65H282.65V400H400V517.36H282.65V634.72H165.29Z" fill="#4D9ABF" />
          <path d="M517.36 400H634.72V634.72H517.36Z" fill="#F1BE58" />
        </svg>
      );
    default:
      return null;
  }
}
