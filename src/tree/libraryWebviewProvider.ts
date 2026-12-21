import * as vscode from 'vscode';
import { LibraryProvider } from './libraryProvider';

export class LibraryWebviewProvider implements vscode.WebviewViewProvider {
    private view?: vscode.WebviewView;

    constructor(private readonly libraries: LibraryProvider) {}

    resolveWebviewView(view: vscode.WebviewView): void {
        this.view = view;
        view.webview.options = { enableScripts: true };
        view.webview.html = this.getHtml(view.webview);
        view.webview.onDidReceiveMessage(message => {
            if (message.type === 'filter' && typeof message.value === 'string') {
                this.libraries.setFilterText(message.value);
                return;
            }

            if (message.type === 'action' && ['showDetails', 'installLibrary', 'removeLibrary'].includes(message.command)) {
                const library = this.libraries.findLibrary(message.name, message.version, message.isInstalled);
                if (library) {
                    void vscode.commands.executeCommand(`libmanager.${message.command}`, library);
                }
            }
        });

        this.libraries.onDidChangeTreeData(() => this.sendLibraries());
        this.sendLibraries();
    }

    private sendLibraries(): void {
        if (!this.view) { return; }
        const data = this.libraries.getVisibleLibraries();
        void this.view.webview.postMessage({
            type: 'libraries',
            filter: this.libraries.getFilterText(),
            installed: data.installed.map(library => ({
                name: library.name,
                version: library.version,
                isInstalled: true
            })),
            available: data.available.map(library => ({
                name: library.name,
                version: library.version,
                isInstalled: false
            }))
        });
    }

    private getHtml(webview: vscode.Webview): string {
        const nonce = getNonce();
        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
    <title>Libraries</title>
    <style>
        * { box-sizing: border-box; }
        body { padding: 8px 10px 14px; color: var(--vscode-foreground); background: var(--vscode-sideBar-background); font: var(--vscode-font-size) var(--vscode-font-family); }
        .search { position: sticky; top: 0; z-index: 1; padding: 4px 0 10px; background: var(--vscode-sideBar-background); }
        input { width: 100%; height: 28px; padding: 4px 8px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 2px; outline: none; }
        input:focus { border-color: var(--vscode-focusBorder); }
        .section { margin: 4px 0 12px; }
        .section-title { display: flex; justify-content: space-between; padding: 5px 2px; color: var(--vscode-sideBarSectionHeader-foreground, var(--vscode-foreground)); font-weight: 600; }
        .section-count, .version-count { color: var(--vscode-descriptionForeground); font-size: 11px; font-weight: 400; }
        details.group { margin: 1px 0; }
        summary { display: flex; align-items: center; justify-content: flex-start; gap: 6px; min-height: 25px; padding: 2px 4px; cursor: pointer; list-style-position: inside; }
        summary:hover, .row:hover { background: var(--vscode-list-hoverBackground); }
        .group-name { flex: 1; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .version-count { margin-left: auto; white-space: nowrap; }
        .row { display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 4px 3px 23px; }
        .icon { width: 15px; height: 15px; flex: 0 0 15px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
        .group-icon { color: var(--vscode-descriptionForeground); }
        .package-icon.available { color: var(--vscode-descriptionForeground); }
        .package-icon.installed { color: var(--vscode-testing-iconPassed, var(--vscode-descriptionForeground)); }
        .row-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .actions { display: flex; gap: 2px; }
        button { padding: 2px 5px; color: var(--vscode-foreground); background: transparent; border: 1px solid transparent; border-radius: 2px; font: inherit; font-size: 11px; cursor: pointer; }
        button:hover { background: var(--vscode-toolbar-hoverBackground); border-color: var(--vscode-panel-border); }
        .empty { padding: 8px 4px; color: var(--vscode-descriptionForeground); }
    </style>
</head>
<body>
    <div class="search">
        <input id="filter" type="search" placeholder="Filter libraries by name or version" aria-label="Filter libraries by name or version">
    </div>
    <main id="libraries"></main>
    <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        const filter = document.getElementById('filter');
        const root = document.getElementById('libraries');
        let filterTimer;

        filter.addEventListener('input', () => {
            clearTimeout(filterTimer);
            filterTimer = setTimeout(() => vscode.postMessage({ type: 'filter', value: filter.value }), 120);
        });

        function escapeHtml(value) {
            return String(value).replace(/[&<>"']/g, character => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            })[character]);
        }

        function renderSection(label, libraries) {
            const groupIcon = '<svg class="icon group-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="5" height="5" rx=".7"></rect><rect x="9.5" y="2" width="5" height="5" rx=".7"></rect><rect x="1.5" y="9" width="5" height="5" rx=".7"></rect><rect x="9.5" y="9" width="5" height="5" rx=".7"></rect></svg>';
            const availableIcon = '<svg class="icon package-icon available" viewBox="0 0 16 16" aria-hidden="true"><path d="m2 4.5 6-3 6 3v7l-6 3-6-3z"></path><path d="m2 4.5 6 3 6-3M8 7.5v7M5 3l6 3"></path></svg>';
            const installedIcon = '<svg class="icon package-icon installed" viewBox="0 0 16 16" aria-hidden="true"><path d="m2 4.5 6-3 6 3v7l-6 3-6-3z"></path><path d="m2 4.5 6 3 6-3M8 7.5v7M5 3l6 3"></path><path d="m5.2 9.5 1.8 1.8 3.8-4"></path></svg>';
            const groups = new Map();
            for (const library of libraries) {
                if (!groups.has(library.name)) groups.set(library.name, []);
                groups.get(library.name).push(library);
            }
            const sortedGroups = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
            const section = document.createElement('section');
            section.className = 'section';
            section.innerHTML = '<div class="section-title"><span>' + escapeHtml(label) + '</span><span class="section-count">' + libraries.length + '</span></div>';

            for (const [name, versions] of sortedGroups) {
                const group = document.createElement('details');
                group.className = 'group';
                group.open = true;
                const items = versions.map(library => {
                    const safeName = escapeHtml(library.name);
                    const safeVersion = escapeHtml(library.version);
                    const action = library.isInstalled ? 'removeLibrary' : 'installLibrary';
                    const actionLabel = library.isInstalled ? 'Remove' : 'Install';
                    return '<div class="row">' +
                        (library.isInstalled ? installedIcon : availableIcon) +
                        '<span class="row-name">' + safeName + ' (v' + safeVersion + ')</span>' +
                        '<span class="actions">' +
                        '<button data-action="showDetails" data-name="' + safeName + '" data-version="' + safeVersion + '" data-installed="' + library.isInstalled + '">Details</button>' +
                        '<button data-action="' + action + '" data-name="' + safeName + '" data-version="' + safeVersion + '" data-installed="' + library.isInstalled + '">' + actionLabel + '</button>' +
                        '</span></div>';
                }).join('');
                group.innerHTML = '<summary>' + groupIcon + '<span class="group-name">' + escapeHtml(name) + '</span><span class="version-count">' + versions.length + (versions.length === 1 ? ' version' : ' versions') + '</span></summary>' + items;
                section.appendChild(group);
            }
            if (libraries.length === 0) {
                section.innerHTML += '<div class="empty">No matching libraries</div>';
            }
            return section;
        }

        root.addEventListener('click', event => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;
            vscode.postMessage({
                type: 'action',
                command: button.dataset.action,
                name: button.dataset.name,
                version: button.dataset.version,
                isInstalled: button.dataset.installed === 'true'
            });
        });

        window.addEventListener('message', event => {
            if (event.data.type !== 'libraries') return;
            if (filter.value !== event.data.filter) filter.value = event.data.filter;
            const sections = [];
            if (event.data.installed.length || filter.value) sections.push(renderSection('Installed Libraries', event.data.installed));
            if (event.data.available.length || filter.value) sections.push(renderSection('Available Libraries', event.data.available));
            if (!sections.length) {
                root.innerHTML = '<div class="empty">No libraries loaded</div>';
            } else if (filter.value && !event.data.installed.length && !event.data.available.length) {
                root.innerHTML = '<div class="empty">No libraries match this filter</div>';
            } else {
                root.replaceChildren(...sections);
            }
        });
    </script>
</body>
</html>`;
    }
}

function getNonce(): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return Array.from({ length: 32 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}
