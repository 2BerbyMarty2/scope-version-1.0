// Shared header/nav behavior and the global toast helper used by every page.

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
        document.getElementById(id)?.classList.add('active');
    };

    if (currentPath.includes('/annotator')) {
        setActive('nav-annotator');
    } else if (currentPath.includes('/train')) {
        setActive('nav-train');
    } else if (currentPath.includes('/performance')) {
        setActive('nav-performance');
    } else if (currentPath === '/' || currentPath === '') {
        setActive('nav-dashboard');
        setActive('nav-other');
    } else if (currentPath.includes('/video')) {
        setActive('nav-video');
        setActive('nav-other');
    } else if (currentPath.includes('/settings')) {
        setActive('nav-settings');
        setActive('nav-other');
    }

    // Touch-friendly toggle for the "Other" dropdown (hover alone doesn't work on mobile)
    const otherWrap = document.getElementById('nav-other-wrap');
    const otherToggle = document.getElementById('nav-other');
    otherToggle?.addEventListener('click', (e: MouseEvent) => {
        e.stopPropagation();
        otherWrap?.classList.toggle('open');
    });
    document.addEventListener('click', () => {
        otherWrap?.classList.remove('open');
    });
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
