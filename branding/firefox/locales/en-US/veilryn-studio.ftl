# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

## about:studio, the Customization Studio (studio/studio.html)

veilryn-studio-title = Customization Studio
veilryn-studio-heading = Customization Studio
veilryn-studio-search =
    .placeholder = Search settings
    .aria-label = Search settings
veilryn-studio-nav =
    .aria-label = Categories
veilryn-studio-colours = Colours and themes
veilryn-studio-tabs = Tabs and density
veilryn-studio-type = Typography
veilryn-studio-no-results = No settings match your search.
veilryn-studio-reset = Reset this section
veilryn-studio-reset-all = Reset everything
veilryn-studio-reset-all-title = Reset the Customization Studio
veilryn-studio-reset-all-body = Return palette, colours, accent, compact mode, square tabs and font to the Veilryn defaults?

veilryn-studio-palette = Colour palette
veilryn-studio-palette-hint = Recolours toolbars, tabs, menus, the sidebar and Veilryn's pages. Websites are not affected.
veilryn-studio-palette-keywords =
    .data-keywords = colour color theme palette dark background
veilryn-studio-accent = Accent colour
veilryn-studio-accent-hint = For the Veilryn palette; the other palettes bring their own accent.
veilryn-studio-accent-keywords =
    .data-keywords = colour color highlight accent
veilryn-studio-compact = Compact mode
veilryn-studio-compact-hint = Smaller tabs, address bar and spacing.
veilryn-studio-compact-keywords =
    .data-keywords = density size small spacing
veilryn-studio-square = Square tabs
veilryn-studio-square-hint = Plain rectangular tabs instead of cut corners.
veilryn-studio-square-keywords =
    .data-keywords = tabs shape corners
veilryn-studio-font = Use the Veilryn font
veilryn-studio-font-hint = The Veilryn font for menus, tabs and Veilryn's pages. Websites keep their own fonts.
veilryn-studio-font-keywords =
    .data-keywords = font typography text letters

## Custom colours and saved palettes

veilryn-studio-slot-bg-main = Window background
veilryn-studio-slot-bg-primary = Page and content background
veilryn-studio-slot-bg-toolbar = Toolbar
veilryn-studio-slot-bg-panel = Panels and cards
veilryn-studio-slot-bg-elevated = Raised surfaces
veilryn-studio-slot-border = Borders
veilryn-studio-slot-graphite = Controls and dividers
veilryn-studio-slot-separator = Separators
veilryn-studio-slot-sidebar-bg = Sidebar
veilryn-studio-slot-text-primary = Main text
veilryn-studio-slot-text-secondary = Secondary text
veilryn-studio-slot-icon = Icons
veilryn-studio-slot-selection = Selected text
veilryn-studio-slot-accent = Accent
veilryn-studio-slot-accent-strong = Bright accent
veilryn-studio-slot-highlight = Highlight
veilryn-studio-slot-focus = Focus outline
veilryn-studio-slot-progress = Progress
veilryn-studio-slot-tabbar-bg = Tab bar
veilryn-studio-slot-tab-active-bg = Active tab
veilryn-studio-slot-tab-inactive-bg = Inactive tabs
veilryn-studio-slot-tab-hover-bg = Hovered tab
veilryn-studio-slot-urlbar-bg = Address bar
veilryn-studio-slot-urlbar-text = Address bar text
veilryn-studio-slot-button-bg = Toolbar buttons
veilryn-studio-slot-button-hover = Hovered buttons
veilryn-studio-slot-button-active = Pressed buttons
veilryn-studio-slot-menu-bg = Menus and panels
veilryn-studio-slot-contextmenu-bg = Context menus
veilryn-studio-slot-popup-bg = Permission and notification popups
veilryn-studio-slot-bg-warning = Warnings
veilryn-studio-slot-bg-critical = Errors
veilryn-studio-slot-bg-success = Success
veilryn-studio-slot-notification-bg = Notification bars
veilryn-studio-slot-settings-bg = Settings pages
veilryn-studio-slot-newtab-bg = New tab page
veilryn-studio-slot-scrollbar-thumb = Scrollbar handle
veilryn-studio-slot-scrollbar-track = Scrollbar track
veilryn-studio-group-surfaces = Surfaces
veilryn-studio-group-text = Text
veilryn-studio-group-accent = Accent
veilryn-studio-group-tabs = Tabs
veilryn-studio-group-addressbar = Address bar
veilryn-studio-group-buttons = Buttons
veilryn-studio-group-menus = Menus
veilryn-studio-group-status = Status
veilryn-studio-group-pages = Pages and scrollbars
veilryn-studio-field-picker =
    .aria-label = Colour picker
    .title = Colour picker
veilryn-studio-field-value =
    .aria-label = Colour value
    .title = Colour value
    .placeholder = Default
veilryn-studio-field-red =
    .aria-label = Red
    .title = Red
veilryn-studio-field-green =
    .aria-label = Green
    .title = Green
veilryn-studio-field-blue =
    .aria-label = Blue
    .title = Blue
veilryn-studio-field-opacity =
    .aria-label = Opacity
    .title = Opacity
veilryn-studio-field-angle =
    .aria-label = Gradient angle
    .title = Gradient angle
veilryn-studio-field-from =
    .aria-label = Gradient start colour
    .title = Gradient start colour
veilryn-studio-field-to =
    .aria-label = Gradient end colour
    .title = Gradient end colour
veilryn-studio-field-reset = Reset
veilryn-studio-gradient = Gradient
veilryn-studio-gradient-apply = Use gradient

veilryn-studio-custom = Custom colours
veilryn-studio-custom-hint = Your changes sit on top of the chosen palette. Values are #hex or rgb(); tab bar, active tab, sidebar, Settings and new tab also take a linear gradient. Websites are never recoloured.
veilryn-studio-overrides =
    { $count ->
        [one] 1 custom colour is applied on top of the palette.
       *[other] { $count } custom colours are applied on top of the palette.
    }
veilryn-studio-clear-overrides = Clear them
veilryn-studio-contrast-text-primary = Main text on the page background is hard to read (contrast { $ratio }:1, aim for 4.5:1).
veilryn-studio-contrast-text-secondary = Secondary text on panels is hard to read (contrast { $ratio }:1, aim for 4.5:1).
veilryn-studio-contrast-urlbar-text = Address bar text is hard to read (contrast { $ratio }:1, aim for 4.5:1).

veilryn-studio-saved = Your palettes
veilryn-studio-saved-keywords =
    .data-keywords = save saved palette import export file share custom
veilryn-studio-name =
    .placeholder = Palette name
    .aria-label = Palette name
veilryn-studio-save = Save current colours
veilryn-studio-export-button = Export
veilryn-studio-import-button = Import
veilryn-studio-export = Export palette
veilryn-studio-import = Import palette
veilryn-studio-file-type = Veilryn palette
veilryn-studio-use = Use
veilryn-studio-delete = Delete
veilryn-studio-delete-title = Delete palette
veilryn-studio-delete-body = Delete the saved palette “{ $name }”?
veilryn-studio-status-name = Type a name for the palette first.
veilryn-studio-status-default = The default look has no colours of its own to save. Pick a palette or change a colour first.
veilryn-studio-status-full = You can save up to { $max } palettes. Delete one first.
veilryn-studio-status-saved = Saved “{ $name }”.
veilryn-studio-status-exported = Palette exported.
veilryn-studio-status-write-failed = The file could not be written.
veilryn-studio-status-imported = Imported “{ $name }”. Choose Use to apply it.
veilryn-studio-status-bad-file = That file is not a valid Veilryn palette.

## Custom CSS

veilryn-studio-css = Custom CSS
veilryn-studio-css-keywords =
    .data-keywords = css style stylesheet advanced code userchrome
veilryn-studio-css-warning = For Veilryn's own windows only, never websites. Only use CSS you understand: it can rearrange or disguise the browser's interface. If it goes wrong, switch it off here, or start Veilryn in Troubleshoot Mode.
veilryn-studio-css-enabled = Use my custom CSS
veilryn-studio-css-enabled-hint = While it is on, the address bar and security indicators are protected: they stay visible and the address keeps fixed colours.
veilryn-studio-css-text =
    .aria-label = Custom CSS
    .placeholder = #nav-bar {"{"} padding-block: 4px !important; {"}"}
veilryn-studio-css-preview = Live preview
veilryn-studio-css-apply = Save and apply
veilryn-studio-css-revert = Revert
veilryn-studio-css-import = Import CSS
veilryn-studio-css-export = Export CSS
veilryn-studio-css-confirm-title = Use custom CSS?
veilryn-studio-css-confirm-body = Custom CSS can change how Veilryn looks in ways that mislead you. Only turn it on for CSS you wrote or have read and understood.
veilryn-studio-css-status-errors = Fix the problems listed above. Nothing was applied.
veilryn-studio-css-status-preview = Previewing in your browser windows. Not saved.
veilryn-studio-css-status-preview-off = Preview off.
veilryn-studio-css-status-applied = Saved and applied.
veilryn-studio-css-status-saved = Saved. Custom CSS is off.
veilryn-studio-css-status-reverted = Back to the saved stylesheet.
veilryn-studio-css-status-imported = Loaded into the editor. Read it, then preview or apply it.
veilryn-studio-css-status-read-failed = That file could not be read, or is larger than 256 KB.
veilryn-studio-css-status-exported = Stylesheet exported.
veilryn-studio-css-hooks = Useful selectors
veilryn-studio-css-hooks-list = #navigator-toolbox, #TabsToolbar, .tabbrowser-tab, #nav-bar, #urlbar, #PanelUI-menu-button, sidebar-main, #sidebar-box, menupopup, panel, findbar, notification-message. Colours are variables such as --veil-bg-primary, --veil-text-primary, --veil-accent-strong and --veil-tab-active-bg; the Custom colours page lists what each one paints.
veilryn-studio-css-rules = Not allowed: backslash escapes, @import and other loading rules, url() except inline images, and functions such as image-set() and attr(). As in userChrome.css, add !important so your rule wins over the browser's own styles.

veilryn-studio-css-sheet = Stylesheet
veilryn-studio-css-sheet-on = Use this stylesheet
veilryn-studio-css-name =
    .placeholder = Stylesheet name
    .aria-label = Stylesheet name
veilryn-studio-css-new = New
veilryn-studio-css-rename = Rename
veilryn-studio-css-new-name = Stylesheet { $n }
veilryn-studio-css-delete-title = Delete stylesheet
veilryn-studio-css-delete-body = Delete the stylesheet “{ $name }”? Its CSS is removed from your profile.
veilryn-studio-css-discard-title = Unsaved changes
veilryn-studio-css-discard-body = Discard the changes you have not saved?
veilryn-studio-css-status-full = You can have up to { $max } stylesheets. Delete one first.
veilryn-studio-css-status-created = New stylesheet created.
veilryn-studio-css-status-renamed = Renamed.
veilryn-studio-css-status-deleted = Stylesheet deleted.
veilryn-studio-css-token-name = Variable
veilryn-studio-css-token-meaning = Paints
veilryn-studio-css-token-value = Now
veilryn-studio-css-token-unset = not set
veilryn-studio-css-token-fallback = Variables marked “not set” only exist once you choose a colour for them, so give a fallback: var(--veil-menu-bg, var(--veil-bg-panel)).

## Problems in custom CSS ($line is the line number)

veilryn-studio-css-error-type = Line { $line }: this is not a stylesheet.
veilryn-studio-css-error-size = Line { $line }: the stylesheet is larger than 256 KB.
veilryn-studio-css-error-escape = Line { $line }: backslash escapes are not allowed. Type the character itself.
veilryn-studio-css-error-control = Line { $line }: control characters are not allowed.
veilryn-studio-css-error-comment = Line { $line }: this comment is never closed.
veilryn-studio-css-error-string = Line { $line }: this text in quotes is never closed.
veilryn-studio-css-error-at-rule = Line { $line }: { $name } is not allowed.
veilryn-studio-css-error-url = Line { $line }: url() may only hold an inline image (data:image/…) or a chrome://branding/content/ file.
veilryn-studio-css-error-function = Line { $line }: { $name } is not allowed.
veilryn-studio-css-error-property = Line { $line }: { $name } is not allowed.

## Style profiles (stage 5)

veilryn-profiles = Profiles
veilryn-profiles-keywords =
    .data-keywords = profile profiles preset presets save look switch startup default
veilryn-profiles-hint = A profile saves your palette, custom colours, accent, compact mode, square tabs and font, so you can switch looks at once. Profiles never hold privacy, security, network or extension settings, and switching does not restart Veilryn.
veilryn-studio-profile-name =
    .placeholder = Profile name
    .aria-label = Profile name
veilryn-studio-profile-save = Save current as profile
veilryn-studio-profile-use = Use
veilryn-studio-profile-duplicate = Duplicate
veilryn-studio-profile-rename = Rename
veilryn-studio-profile-delete = Delete
veilryn-studio-profile-default = Use at startup
veilryn-studio-profile-in-use = In use
veilryn-studio-profile-builtin = Built-in
veilryn-studio-profile-rename-title = Rename profile
veilryn-studio-profile-rename-body = New name
veilryn-studio-profile-delete-title = Delete profile
veilryn-studio-profile-delete-body = Delete the profile “{ $name }”?
veilryn-studio-profile-preset-daily = Daily Driver
veilryn-studio-profile-preset-minimal = Minimal
veilryn-studio-profile-preset-cyberpunk = Cyberpunk
veilryn-studio-profile-preset-gaming = Gaming
veilryn-studio-profile-preset-professional = Professional
veilryn-studio-profile-preset-oled = OLED Black
veilryn-studio-profile-preset-retro = Retro
veilryn-studio-profile-preset-privacy = Privacy Focused
veilryn-studio-profile-status-saved = Saved “{ $name }”.
veilryn-studio-profile-status-used = Profile applied.
veilryn-studio-profile-status-refused = That profile is not valid, so nothing changed.
veilryn-studio-profile-status-full = You can save up to { $max } profiles. Delete one first.
veilryn-studio-profile-status-duplicated = Copied as a new profile.
veilryn-studio-profile-status-renamed = Renamed.
veilryn-studio-profile-status-deleted = Profile deleted.
veilryn-studio-profile-status-default-on = It will be applied at startup.
veilryn-studio-profile-status-default-off = It will not be applied at startup.
