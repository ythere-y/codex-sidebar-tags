# Paths are relative to the repo root, where package-dmg.zsh runs dmgbuild.
format = 'UDZO'
filesystem = 'HFS+'
files = [defines['app']]
symlinks = {'Applications': '/Applications'}
background = 'macos/installer/background.png'
icon = 'macos/SidebarTags.icns'
hide_extension = ['Sidebar Tags.app']
window_rect = ((150, 130), (600, 320))
icon_locations = {'Sidebar Tags.app': (145, 170), 'Applications': (455, 170)}
icon_size = 88
text_size = 14
