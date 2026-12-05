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
