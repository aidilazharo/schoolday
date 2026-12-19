# Native navigation and accessibility (SD-048 / SD-049)

Presentation-only changes: Android system Back returns to the relevant menu, notifications return to Profile, selected group state is announced, search has a persistent label and clear action, module headings are announced, and chat action targets are at least 48 dp. iOS provides named search/clear/composer controls, selected room and tab traits, two-line tab titles and 44 pt chat controls. Existing service, role, membership and purchase gates are unchanged.

Acceptance checklist (not yet executed): on signed or debug builds, test system Back and room Back, search/clear/join, menu state, notifications back to profile, selected-room announcements with TalkBack/VoiceOver, 320–430 pt/dp phone layouts, tablet split view, large text, keyboard open and disabled controls. Confirm no capability or permissions regression. Build/unit-test CI alone does not establish physical-device accessibility acceptance.

## Live submenu parity
The live app now follows the demo module-picker pattern: a bottom-tab press or Connect options opens a dismissible overlay without first replacing the current workspace with a menu page. Web uses a modal dialog, Android a ModalBottomSheet, and iOS a SwiftUI sheet. Selecting a destination closes the overlay; dismissing it leaves the prior workspace unchanged. Rankings remains a separate destination accessible from Awards, and version/credits remain accessible from Me. Unimplemented modules remain disabled. Login verification screens also expose a direct resend action for existing-account login, using the API's fixed 30-day unused-code policy; registration resend still requires the original registration details. Successful verification consumes the code.


## Navigation label parity check

On a full checkout, run `node --test apps/app/tests/module-navigation-parity.test.mts`.
This source check compares module IDs, English/Malay/Chinese/Tamil labels,
and workspace module grouping across web, Android and iOS. It does not
change or exercise live navigation, service or role gates, screen reader
speech, or device layouts.
