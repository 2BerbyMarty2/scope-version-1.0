// Projects overview page: create and delete projects.

import { showToast } from './base.js';

interface Project {
    id: string;
    name: string;
    task_type: string;
}

interface CreateProjectResponse {
    success: boolean;
    project?: Project;
    error?: string;
}

interface DeleteProjectResponse {
    success: boolean;
    error?: string;
}

(function setupCreateProjectForm(): void {
    const form = document.getElementById('createProjectForm') as HTMLFormElement | null;
    const nameInput = document.getElementById('project_name') as HTMLInputElement | null;
    const taskTypeSelect = document.getElementById('project_task_type') as HTMLSelectElement | null;
    const btn = document.getElementById('btnCreateProject') as HTMLButtonElement | null;
    if (!form || !nameInput || !taskTypeSelect || !btn) return;

    form.addEventListener('submit', async (e: SubmitEvent) => {
        e.preventDefault();
        btn.disabled = true;
        btn.textContent = 'Creating...';

        try {
            const res = await fetch('/api/projects/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: nameInput.value.trim(), task_type: taskTypeSelect.value }),
            });
            const data: CreateProjectResponse = await res.json();
            if (data.success) {
                location.reload();
            } else {
                showToast(data.error || 'Could not create project', true);
                btn.disabled = false;
                btn.textContent = 'Create Project';
            }
        } catch (err) {
            console.error(err);
            showToast('Network error while creating project', true);
            btn.disabled = false;
            btn.textContent = 'Create Project';
        }
    });
})();

(function setupDeleteButtons(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-delete-project]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const projectId = btn.dataset.deleteProject!;
            const projectName = btn.dataset.projectName || 'this project';
            if (!window.confirm(`Delete "${projectName}"? This only removes it from S.C.O.P.E. - its dataset folder and files on disk are left untouched.`)) {
                return;
            }

            btn.disabled = true;
            try {
                const res = await fetch(`/api/projects/${projectId}/`, { method: 'DELETE' });
                const data: DeleteProjectResponse = await res.json();
                if (data.success) {
                    location.reload();
                } else {
                    showToast(data.error || 'Could not delete project', true);
                    btn.disabled = false;
                }
            } catch (err) {
                console.error(err);
                showToast('Network error while deleting project', true);
                btn.disabled = false;
            }
        });
    });
})();
