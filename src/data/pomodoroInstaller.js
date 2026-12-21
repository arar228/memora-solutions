// The web renderer and the downloadable Windows installer ship independently.
// Pin the tag and checksum together so a new GitHub release cannot silently
// change the binary beneath an older cached page.
export const installer = Object.freeze({
    tag: 'v1.4.1',
    date: '2026-08-01',
    file: 'Memora-Pomodoro-Setup.exe',
    sha256: 'de8608b026f4eec9a2681dc018e73158c58caa0b361037cbb2f5f3b2ef0e6b4f',
});

const root = 'https://github.com/arar228/memora-solutions/releases';
export const releaseUrl = root + '/tag/' + installer.tag;
export const installerUrl = root + '/download/' + installer.tag + '/' + installer.file;
