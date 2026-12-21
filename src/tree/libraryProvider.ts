import * as vscode from 'vscode';
import { PackageRepository, LibraryInfo } from '../core/interfaces';
import * as path from 'path';
import * as fs from 'fs-extra';

export class Library extends vscode.TreeItem {
    constructor(
        public readonly name: string,
        public readonly version: string,
        public readonly isInstalled: boolean,
        public readonly downloadUrl?: string,
        public readonly size?: string,
        public readonly lastModified?: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState = vscode.TreeItemCollapsibleState.None
    ) {
        super(`${name} (v${version})`, collapsibleState);
        
        this.tooltip = `${name} - Version ${version}`;
        this.contextValue = isInstalled ? 'installedLibrary' : 'availableLibrary';
        
        // Iconos diferentes para instaladas vs disponibles
        this.iconPath = new vscode.ThemeIcon(
            isInstalled ? 'package-installed' : 'package',
            isInstalled ? new vscode.ThemeColor('charts.green') : undefined
        );

        // Descripción con estado
        this.description = isInstalled ? 'Installed' : 'Available';
    }
}

export class LibraryNameGroup extends vscode.TreeItem {
    constructor(
        public readonly name: string,
        public readonly libraries: Library[],
        collapsibleState: vscode.TreeItemCollapsibleState = vscode.TreeItemCollapsibleState.Expanded
    ) {
        super(name, collapsibleState);
        this.tooltip = `${name} (${libraries.length} versions)`;
        this.contextValue = 'libraryNameGroup';
        this.iconPath = new vscode.ThemeIcon('symbol-namespace');
        this.description = `${libraries.length} versions`;
    }
}

export class LibraryCategory extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly libraries: Library[]
    ) {
        super(label, collapsibleState);
        this.tooltip = `${label} (${libraries.length} libraries)`;
        this.contextValue = 'category';
        this.iconPath = new vscode.ThemeIcon('folder');
        this.description = `${libraries.length} libraries`;
    }
}

export class LibraryProvider implements vscode.TreeDataProvider<Library | LibraryCategory | LibraryNameGroup> {
    private _onDidChangeTreeData: vscode.EventEmitter<Library | LibraryCategory | LibraryNameGroup | undefined | null | void> = new vscode.EventEmitter<Library | LibraryCategory | LibraryNameGroup | undefined | null | void>();
    readonly onDidChangeTreeData: vscode.Event<Library | LibraryCategory | LibraryNameGroup | undefined | null | void> = this._onDidChangeTreeData.event;

    private availableLibraries: Library[] = [];
    private installedLibraries: Library[] = [];
    private filterText = '';

    constructor(private repository: PackageRepository) {
        this.refresh();
    }

    async refresh(): Promise<void> {
        await this.loadLibraries();
    }

    getFilterText(): string {
        return this.filterText;
    }

    setFilterText(value: string): void {
        this.filterText = value.trim();
        this._onDidChangeTreeData.fire();
    }

    getVisibleLibraries(): { installed: Library[]; available: Library[] } {
        return {
            installed: this.filterLibraries([...this.installedLibraries]).sort(compareLibraries),
            available: this.filterLibraries([...this.availableLibraries]).sort(compareLibraries)
        };
    }

    findLibrary(name: string, version: string, isInstalled: boolean): Library | undefined {
        const libraries = isInstalled ? this.installedLibraries : this.availableLibraries;
        return libraries.find(library => library.name === name && library.version === version);
    }

    getTreeItem(element: Library | LibraryCategory | LibraryNameGroup): vscode.TreeItem {
        return element;
    }

    getChildren(element?: Library | LibraryCategory | LibraryNameGroup): Thenable<(Library | LibraryCategory | LibraryNameGroup)[]> {
        if (!element) {
            // Root level - mostrar categorías
            const categories: LibraryCategory[] = [];
            const installedLibraries = this.filterLibraries(this.installedLibraries);
            const availableLibraries = this.filterLibraries(this.availableLibraries);
            
            if (installedLibraries.length > 0) {
                categories.push(new LibraryCategory(
                    'Installed Libraries',
                    vscode.TreeItemCollapsibleState.Expanded,
                    installedLibraries
                ));
            }
            
            if (availableLibraries.length > 0) {
                categories.push(new LibraryCategory(
                    'Available Libraries',
                    vscode.TreeItemCollapsibleState.Expanded,
                    availableLibraries
                ));
            }

            if (categories.length === 0) {
                // Mostrar mensaje si no hay librerías
                return Promise.resolve([]);
            }

            return Promise.resolve(categories);
        } else if (element instanceof LibraryCategory) {
            // Agrupar librerías por nombre para mostrar encabezados de versión
            const groups = new Map<string, Library[]>();
            for (const lib of element.libraries) {
                if (!groups.has(lib.name)) {
                    groups.set(lib.name, []);
                }
                groups.get(lib.name)!.push(lib);
            }
            const groupItems = Array.from(groups.entries()).map(([name, libs]) =>
                new LibraryNameGroup(name, [...libs].sort((a, b) => compareVersionsDescending(a.version, b.version)))
            ).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
            return Promise.resolve(groupItems);
        } else if (element instanceof LibraryNameGroup) {
            // Devolver las versiones de esta librería
            return Promise.resolve(element.libraries);
        } else {
            // Library items (hojas) no tienen hijos
            return Promise.resolve([]);
        }
    }

    private async loadLibraries(): Promise<void> {
        try {
            // Cargar librerías disponibles desde Nexus
            const availableLibraries = await this.repository.getAvailableLibraries();
            console.log(`Loaded ${availableLibraries.length} libraries from Nexus:`,
                availableLibraries.map(lib => `${lib.name}@${lib.version}`));
            
            // Cargar librerías instaladas desde el proyecto local
            const installedLibraries = await this.getInstalledLibraries();
            console.log(`Found ${installedLibraries.length} installed libraries:`,
                installedLibraries.map(lib => `${lib.name}@${lib.version}`));

            // Convertir a objetos Library
            this.availableLibraries = availableLibraries
                .filter(lib => !installedLibraries.some(installed => 
                    installed.name === lib.name && installed.version === lib.version))
                .map(lib => new Library(lib.name, lib.version, false, lib.downloadUrl, lib.size, lib.lastModified));

            this.installedLibraries = installedLibraries
                .map(lib => new Library(lib.name, lib.version, true, undefined, lib.size, lib.lastModified));

            console.log(`Available libraries: ${this.availableLibraries.length}, Installed: ${this.installedLibraries.length}`);
            this._onDidChangeTreeData.fire();

        } catch (error) {
            console.error('Error loading libraries:', error);
            vscode.window.showErrorMessage(`Failed to load libraries: ${error}`);
        }
    }

    private filterLibraries(libraries: Library[]): Library[] {
        if (!this.filterText) { return libraries; }
        const query = this.filterText.toLocaleLowerCase();
        return libraries.filter(library =>
            library.name.toLocaleLowerCase().includes(query) ||
            library.version.toLocaleLowerCase().includes(query)
        );
    }

    private async getInstalledLibraries(): Promise<LibraryInfo[]> {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            return [];
        }

        try {
            const pubspecPath = path.join(workspaceFolder.uri.fsPath, 'pubspec.yaml');
            
            if (!await fs.pathExists(pubspecPath)) {
                return [];
            }

            const pubspecContent = await fs.readFile(pubspecPath, 'utf8');
            const yaml = require('yaml');
            const pubspec = yaml.parse(pubspecContent);

            const installedLibraries: LibraryInfo[] = [];
            const config = vscode.workspace.getConfiguration('abexa');
            const packagesDir = config.get('packagesDirectory', 'packages');

            if (pubspec.dependencies) {
                for (const [name, dependency] of Object.entries(pubspec.dependencies)) {
                    if (dependency && typeof dependency === 'object' && (dependency as any).path) {
                        const dependencyPath = (dependency as any).path;
                        
                        // Verificar si es una librería ABEXA (está en el directorio packages)
                        if (dependencyPath.includes(packagesDir)) {
                            // Intentar obtener la versión del pubspec.yaml de la librería
                            const libPubspecPath = path.join(workspaceFolder.uri.fsPath, dependencyPath, 'pubspec.yaml');
                            
                            if (await fs.pathExists(libPubspecPath)) {
                                try {
                                    const libPubspecContent = await fs.readFile(libPubspecPath, 'utf8');
                                    const libPubspec = yaml.parse(libPubspecContent);
                                    
                                    installedLibraries.push({
                                        name: name,
                                        version: libPubspec.version || '0.0.0',
                                        downloadUrl: ''
                                    });
                                } catch (error) {
                                    console.error(`Error reading pubspec for ${name}:`, error);
                                }
                            }
                        }
                    }
                }
            }

            return installedLibraries;
        } catch (error) {
            console.error('Error reading installed libraries:', error);
            return [];
        }
    }

    public getAvailableLibraries(): Library[] {
        return this.availableLibraries;
    }

    public getInstalledLibrariesList(): Library[] {
        return this.installedLibraries;
    }
}

function compareVersionsDescending(left: string, right: string): number {
    const compareAscending = (first: string, second: string): number => {
        const parse = (version: string) => {
            const normalized = version.trim().replace(/^v/i, '').split('+', 1)[0];
            const [core, prerelease = ''] = normalized.split('-', 2);
            if (!/^\d+(\.\d+)*$/.test(core)) { return undefined; }
            return {
                core: core.split('.').map(Number),
                prerelease: prerelease ? prerelease.split('.') : []
            };
        };

        const a = parse(first);
        const b = parse(second);
        if (!a || !b) {
            return first.localeCompare(second, undefined, { numeric: true, sensitivity: 'base' });
        }

        const coreLength = Math.max(a.core.length, b.core.length);
        for (let index = 0; index < coreLength; index++) {
            const difference = (a.core[index] ?? 0) - (b.core[index] ?? 0);
            if (difference !== 0) { return Math.sign(difference); }
        }

        if (a.prerelease.length === 0 && b.prerelease.length > 0) { return 1; }
        if (a.prerelease.length > 0 && b.prerelease.length === 0) { return -1; }
        for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index++) {
            const aPart = a.prerelease[index];
            const bPart = b.prerelease[index];
            if (aPart === undefined) { return -1; }
            if (bPart === undefined) { return 1; }
            const aNumeric = /^\d+$/.test(aPart);
            const bNumeric = /^\d+$/.test(bPart);
            if (aNumeric && bNumeric) {
                const difference = Number(aPart) - Number(bPart);
                if (difference !== 0) { return Math.sign(difference); }
            } else if (aNumeric !== bNumeric) {
                return aNumeric ? -1 : 1;
            } else {
                const difference = aPart.localeCompare(bPart, undefined, { sensitivity: 'base' });
                if (difference !== 0) { return Math.sign(difference); }
            }
        }
        return 0;
    };

    return compareAscending(right, left);
}

function compareLibraries(left: Library, right: Library): number {
    return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }) ||
        compareVersionsDescending(left.version, right.version);
}
