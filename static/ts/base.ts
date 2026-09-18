// Shared header/nav behavior, the global toast helper, and the current
// project id (set by base.html on project-scoped pages) used by every page.

declare global {
    // eslint-disable-next-line no-var
    var SCOPE_PROJECT_ID: string | undefined;
}

function requireEl<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) {
        throw new Error(`Expected element #${id} to exist`);
    }
    return el as T;
}

(function setupNav(): void {
    const currentPath = window.location.pathname;

    const setActive = (id: string): void => {
        const el = document.getElementById(id);
        el?.classList.add('active');
        el?.setAttribute('aria-selected', 'true');
    };

    if (currentPath.includes('/annotator')) {
        setActive('nav-annotator');
    } else if (currentPath.includes('/train')) {
        setActive('nav-train');
    } else if (currentPath === '/' || currentPath === '') {
        setActive('nav-projects');
    } else if (currentPath.startsWith('/project/')) {
        setActive('nav-dashboard');
    }
})();

export function showToast(message: string, isError: boolean = false): void {
    const toast = requireEl<HTMLDivElement>('toast');
    toast.textContent = message;
    toast.classList.toggle('error', isError);
    toast.classList.add('show');
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}
