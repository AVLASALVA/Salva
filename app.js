// Configuración de Supabase
const SUPABASE_URL = "https://evktqhhiqxsnybynbtds.supabase.co";
const SUPABASE_KEY = "sb_publishable_jWiY7-nyFZneZYpBPNrDDg_XO3u3MbY";

// Inicializar Supabase
let supabaseClient;

try {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: {
            persistSession: true,
            autoRefreshToken: true
        }
    });
    console.log("Supabase inicializado correctamente");
} catch (error) {
    console.error("Error inicializando Supabase:", error);
    showMessage("login-message", "Error cargando Supabase. Por favor recarga la página.", "error");
}

// Restaurar sesión persistente para que no se cierre al recargar
window.addEventListener('DOMContentLoaded', async () => {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (session && session.user) {
            const isOp = await checkOperator(session.user.email);
            if (isOp) {
                userEmail.textContent = session.user.email;
                loginScreen.classList.add('hidden');
                dashboardScreen.classList.remove('hidden');

                // Configurar visibilidad inicial de filtros y columnas
                const cobroFilters = document.getElementById('cobro-filters');
                if (cobroFilters) {
                    cobroFilters.style.display = 'flex';
                }
                updatePaymentColumnsVisibility(activeSection);

                await loadUsers();
                // Actualizar automáticamente cada 5 segundos para ver estado en vivo
                setInterval(loadUsers, 5000);
            }
        }
    } catch (e) {
        console.error("Error restaurando sesión:", e);
    }
});

// Elementos del DOM
const loginScreen = document.getElementById('login-screen');
const dashboardScreen = document.getElementById('dashboard-screen');
const loginForm = document.getElementById('login-form');
const logoutBtn = document.getElementById('logout-btn');
const userEmail = document.getElementById('user-email');
const createUserBtn = document.getElementById('create-user-btn');
const searchInput = document.getElementById('search-input');
const usersTableBody = document.getElementById('users-table-body');
const userModal = document.getElementById('user-modal');
const userModalForm = document.getElementById('user-modal-form');
const cancelUserModal = document.getElementById('cancel-user-modal');

let users = [];
let currentFilter = 'all';
let activeSection = 'clientes_path';
let cobroFilter = 'all';
let cobroDraft = null;

window.switchSectionTab = (section) => {
    activeSection = section;
    const tabPath = document.getElementById('tab-path');
    const tabIsac = document.getElementById('tab-isac');
    const tabTotal = document.getElementById('tab-total');
    const tabVip = document.getElementById('tab-vip');
    if (tabPath) tabPath.classList.toggle('active', section === 'clientes_path');
    if (tabIsac) tabIsac.classList.toggle('active', section === 'clientes_isac');
    if (tabTotal) tabTotal.classList.toggle('active', section === 'total');
    if (tabVip) tabVip.classList.toggle('active', section === 'vip');

    // Mostrar/ocultar filtros de cobro según la sección
    const cobroFilters = document.getElementById('cobro-filters');
    if (cobroFilters) {
        cobroFilters.style.display = section === 'vip' ? 'none' : 'flex';
    }

    // Mostrar/ocultar columnas de pago según la sección
    updatePaymentColumnsVisibility(section);

    renderUsers();
    updateStats();
};

function updatePaymentColumnsVisibility(section) {
    const metaCol = document.querySelector('#users-table th:nth-child(4)');
    const cobroCol = document.querySelector('#users-table th:nth-child(5)');
    const enviadoCol = document.querySelector('#users-table th:nth-child(6)');
    const estadoPagoCol = document.querySelector('#users-table th.th-estado-pago');

    if (section === 'vip') {
        if (metaCol) metaCol.style.display = 'none';
        if (cobroCol) cobroCol.style.display = 'none';
        if (enviadoCol) enviadoCol.style.display = 'none';
        if (estadoPagoCol) estadoPagoCol.style.display = 'none';
    } else if (section === 'total') {
        if (metaCol) metaCol.style.display = 'none';
        if (cobroCol) cobroCol.style.display = 'none';
        if (enviadoCol) enviadoCol.style.display = 'none';
        if (estadoPagoCol) estadoPagoCol.style.display = '';
    } else {
        if (metaCol) metaCol.style.display = '';
        if (cobroCol) cobroCol.style.display = '';
        if (enviadoCol) enviadoCol.style.display = '';
        if (estadoPagoCol) estadoPagoCol.style.display = 'none';
    }
}

function getUserSection(u) {
    if (!u) return 'clientes_path';
    const sec = u.horario_activacion?._seccion;
    if (sec === 'vip' || (u.plan && u.plan.toLowerCase().includes('vip'))) return 'vip';
    if (u.usuario === 'paramostrarlealosclientes') return 'testeo';
    if (sec === 'clientes_isac') return 'clientes_isac';
    return 'clientes_path';
}

function renderOperadorCell(u) {
    const sec = getUserSection(u);
    if (sec === 'vip') {
        return '<span class="badge">💎 Vip</span>';
    }
    return `
        <select onchange="changeUserOperator('${u.id}', this.value)" title="Mover este cliente de operador" style="padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font-size:12px; font-weight:600; background:#fff; cursor:pointer;">
            <option value="clientes_path" ${sec === 'clientes_path' ? 'selected' : ''}>Path</option>
            <option value="clientes_isac" ${sec === 'clientes_isac' ? 'selected' : ''}>Isac</option>
        </select>
    `;
}

window.changeUserOperator = async (id, newSection) => {
    const user = users.find(x => x.id === id);
    if (!user) return;
    if (newSection !== 'clientes_path' && newSection !== 'clientes_isac') return;

    const updatedHorario = { ...(user.horario_activacion || {}) };
    updatedHorario._seccion = newSection;
    user.horario_activacion = updatedHorario;
    renderUsers();
    updateStats();

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({
                horario_activacion: updatedHorario,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) {
            alert("Error moviendo el cliente: " + error.message);
            await loadUsers();
        }
    } catch (e) {
        alert("Error de conexión al mover el cliente");
        await loadUsers();
    }
};

function getStoredPrice(u) {
    if (!u || !u.horario_activacion) return 0;
    const p = u.horario_activacion._precio;
    return (p !== undefined && p !== null && !isNaN(p)) ? Number(p) : 0;
}

function getUserMeta(u) {
    const h = u && u.horario_activacion;
    if (h && h._meta !== undefined && h._meta !== null && h._meta !== '' && !isNaN(Number(h._meta))) {
        return Number(h._meta);
    }
    return getStoredPrice(u);
}

function getUserPrice(u) {
    return getUserMeta(u);
}

function getUserAbonos(u) {
    const h = u && u.horario_activacion;
    if (h && Array.isArray(h._abonos)) {
        return h._abonos
            .map(a => ({
                monto: Number(a && a.monto) || 0,
                fecha: a && a.fecha ? a.fecha : null
            }))
            .filter(a => a.monto > 0);
    }
    if (h && (h._pago === 'pago' || h._pago === true)) {
        const meta = getUserMeta(u);
        return meta > 0 ? [{ monto: meta, fecha: null }] : [];
    }
    return [];
}

function getUserAbonado(u) {
    return getUserAbonos(u).reduce((sum, a) => sum + a.monto, 0);
}

function getCobroEstado(u) {
    const meta = getUserMeta(u);
    const abonado = getUserAbonado(u);
    if (abonado >= meta) return 'pago';
    if (abonado > 0) return 'parcial';
    return 'debe';
}

function materializeBilling(user) {
    const src = (user && user.horario_activacion) || {};
    const horario = { ...src };
    const meta = getUserMeta(user);
    horario._meta = meta;
    horario._precio = meta;
    if (Array.isArray(src._abonos)) {
        horario._abonos = getUserAbonos(user).map(a => ({ monto: a.monto, fecha: a.fecha }));
    } else if (src._pago === 'pago' || src._pago === true) {
        horario._abonos = meta > 0 ? [{ monto: meta, fecha: null }] : [];
    } else {
        horario._abonos = [];
    }
    return horario;
}

function applyPagoFlag(horario) {
    const meta = Number(horario._meta) || 0;
    const abonado = (horario._abonos || []).reduce((sum, a) => sum + (Number(a.monto) || 0), 0);
    horario._meta = meta;
    horario._precio = meta;
    horario._pago = abonado >= meta ? 'pago' : 'no_pago';
    return horario;
}

function copyPrivateFields(fromHorario, target) {
    if (!fromHorario || !target) return;
    Object.keys(fromHorario).forEach(key => {
        if (key.startsWith('_')) target[key] = fromHorario[key];
    });
}

function parsePriceInput(rawValue) {
    if (rawValue === undefined || rawValue === null) return 0;
    const cleaned = String(rawValue).replace(/[^\d]/g, '');
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function formatCOP(num) {
    if (num === undefined || num === null || isNaN(num)) return '$0 COP';
    return '$' + Number(num).toLocaleString('es-CO') + ' COP';
}

function renderPriceCell(u) {
    const price = getUserPrice(u);
    const formatted = formatCOP(price);
    const safeUser = escapeHtml(u.usuario || '');
    return `
        <div style="display:inline-flex; align-items:center; gap:5px;">
            <span class="price-badge" style="font-family:monospace; font-size:12px;">${formatted}</span>
            <button type="button" class="btn btn-secondary btn-sm" onclick="openPriceModal('${u.id}', '${safeUser}', ${price})" title="Subir o bajar la meta" style="padding:3px 6px; font-size:11px; cursor:pointer;">
                ✏️
            </button>
        </div>
    `;
}

function getUserPayment(u) {
    return getCobroEstado(u) === 'pago';
}

function renderPaymentCell(u) {
    const estado = getCobroEstado(u);
    const meta = getUserMeta(u);
    const abonado = getUserAbonado(u);
    const falta = Math.max(0, meta - abonado);
    const pct = meta <= 0 ? 100 : Math.min(100, Math.round((abonado / meta) * 100));
    const label = estado === 'pago' ? '🟢 Pagó' : (estado === 'parcial' ? '🟠 Por partes' : '🔴 Debe');
    const title = estado === 'pago'
        ? 'Meta cumplida. Clic para ver abonos o cambiar la meta'
        : `Falta ${formatCOP(falta)}. Clic para abonar o cambiar la meta`;

    return `
        <button type="button" class="cobro-cell" onclick="openCobroModal('${u.id}')" title="${title}">
            <span class="btn-pago-toggle ${estado === 'debe' ? 'no-pago' : estado}">${label}</span>
            <span class="cobro-line">${formatCOP(abonado)} / ${formatCOP(meta)}</span>
            <span class="cobro-bar ${estado === 'pago' ? 'completo' : ''}"><span style="width:${pct}%"></span></span>
        </button>
    `;
}

window.setCobroFilter = (filter) => {
    cobroFilter = cobroFilter === filter ? 'all' : filter;
    ['falta', 'pago'].forEach(key => {
        const btn = document.getElementById(`cobro-filter-${key}`);
        if (btn) btn.classList.toggle('active', key === cobroFilter);
    });
    renderUsers();
};

function getUserEnviado(u) {
    if (!u || !u.horario_activacion) return false;
    const e = u.horario_activacion._enviado;
    return e === true || e === 'enviado' || e === 'si';
}

function renderEnviadoCell(u) {
    const isEnviado = getUserEnviado(u);
    return `
        <label class="enviado-checklist-label ${isEnviado ? 'enviado' : 'pendiente'}" title="Clic para marcar como enviado o pendiente">
            <input type="checkbox" 
                   ${isEnviado ? 'checked' : ''} 
                   onchange="toggleEnviadoStatus('${u.id}', this.checked)">
            <span>${isEnviado ? '✅ Enviado' : '⏳ Pendiente'}</span>
        </label>
    `;
}

window.toggleEnviadoStatus = async (id, isChecked) => {
    const user = users.find(x => x.id === id);
    if (!user) return;

    const updatedHorario = { ...(user.horario_activacion || {}) };
    updatedHorario._enviado = isChecked;

    // Actualización visual inmediata
    user.horario_activacion = updatedHorario;
    renderUsers();

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({
                horario_activacion: updatedHorario,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) {
            alert("Error actualizando estado de envío: " + error.message);
            await loadUsers();
        }
    } catch (e) {
        alert("Error de conexión al actualizar estado de envío");
        await loadUsers();
    }
};

// Mostrar mensajes
function showMessage(elementId, message, type = '') {
    const element = document.getElementById(elementId);
    if (element) {
        element.textContent = message;
        element.className = type ? `message ${type}` : 'message';
    }
}

// Login
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    showMessage("login-message", "Iniciando sesión...", "");

    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email,
            password
        });

        if (error) {
            console.error("Error de login:", error);
            showMessage("login-message", error.message || "Error al iniciar sesión", "error");
            return;
        }

        const isOperator = await checkOperator(email);
        if (!isOperator) {
            await supabaseClient.auth.signOut();
            showMessage("login-message", "No tienes permisos de administrador", "error");
            return;
        }

        userEmail.textContent = email;
        loginScreen.classList.add('hidden');
        dashboardScreen.classList.remove('hidden');
        showMessage("login-message", "", "");

        // Configurar visibilidad inicial de filtros y columnas
        const cobroFilters = document.getElementById('cobro-filters');
        if (cobroFilters) {
            cobroFilters.style.display = 'flex';
        }
        updatePaymentColumnsVisibility(activeSection);

        await loadUsers();
        setInterval(loadUsers, 5000);
    } catch (error) {
        console.error("Error en login:", error);
        showMessage("login-message", "Error de conexión. Intenta nuevamente.", "error");
    }
});

// Verificar si es operador
async function checkOperator(email) {
    try {
        const { data, error } = await supabaseClient
            .from('operadores')
            .select('email')
            .eq('email', email)
            .single();

        return !error && !!data;
    } catch (error) {
        return false;
    }
}

// Logout
logoutBtn.addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    dashboardScreen.classList.add('hidden');
    loginScreen.classList.remove('hidden');
    loginForm.reset();
});

// Cargar usuarios
async function loadUsers() {
    try {
        const { data, error } = await supabaseClient
            .from('usuarios_app')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.error("Error cargando usuarios:", error);
            usersTableBody.innerHTML = '<tr><td colspan="12">Error cargando licencias</td></tr>';
            return;
        }

        users = data || [];
        renderUsers();
        updateStats();
    } catch (error) {
        console.error("Error en loadUsers:", error);
    }
}

// Estadísticas
function updateStats() {
    const pathUsers = users.filter(u => getUserSection(u) === 'clientes_path');
    const isacUsers = users.filter(u => getUserSection(u) === 'clientes_isac');
    const totalUsers = [...pathUsers, ...isacUsers];
    const vipUsers = users.filter(u => getUserSection(u) === 'vip');

    const countPathEl = document.getElementById('count-path');
    const countIsacEl = document.getElementById('count-isac');
    const countTotalEl = document.getElementById('count-total');
    const countVipEl = document.getElementById('count-vip');
    if (countPathEl) countPathEl.textContent = pathUsers.length;
    if (countIsacEl) countIsacEl.textContent = isacUsers.length;
    if (countTotalEl) countTotalEl.textContent = totalUsers.length;
    if (countVipEl) countVipEl.textContent = vipUsers.length;

    const totalEl = document.getElementById('stat-total');
    const titleEl = document.getElementById('stat-title-count');
    const salesEl = document.getElementById('stat-sales');
    const salesCardEl = document.getElementById('stat-sales-card');
    const paidEl = document.getElementById('stat-paid');
    const pendingEl = document.getElementById('stat-pending');
    const paidCardEl = document.getElementById('stat-paid-card');
    const pendingCardEl = document.getElementById('stat-pending-card');

    if (activeSection === 'vip') {
        if (totalEl) totalEl.textContent = vipUsers.length;
        if (titleEl) titleEl.textContent = 'Licencias VIP 💎';
        if (salesCardEl) salesCardEl.style.display = 'none';
        if (paidCardEl) paidCardEl.style.display = 'none';
        if (pendingCardEl) pendingCardEl.style.display = 'none';
    } else if (activeSection === 'total') {
        if (totalEl) totalEl.textContent = totalUsers.length;
        if (titleEl) titleEl.textContent = 'Total (Path + Isac)';
        if (salesCardEl) salesCardEl.style.display = 'block';
        if (paidCardEl) paidCardEl.style.display = 'block';
        if (pendingCardEl) pendingCardEl.style.display = 'block';

        const totalMeta = totalUsers.reduce((sum, u) => sum + getUserMeta(u), 0);
        const totalAbonado = totalUsers.reduce((sum, u) => sum + getUserAbonado(u), 0);
        const totalPendiente = totalUsers.reduce((sum, u) => sum + Math.max(0, getUserMeta(u) - getUserAbonado(u)), 0);

        if (salesEl) salesEl.textContent = formatCOP(totalMeta);
        if (paidEl) paidEl.textContent = formatCOP(totalAbonado);
        if (pendingEl) pendingEl.textContent = formatCOP(totalPendiente);
    } else {
        const targetUsers = activeSection === 'clientes_isac'
            ? isacUsers
            : pathUsers;
        const targetTitle = activeSection === 'clientes_isac'
            ? 'Clientes Isac'
            : 'Clientes Path';

        if (totalEl) totalEl.textContent = targetUsers.length;
        if (titleEl) titleEl.textContent = targetTitle;
        if (salesCardEl) salesCardEl.style.display = 'block';
        if (paidCardEl) paidCardEl.style.display = 'block';
        if (pendingCardEl) pendingCardEl.style.display = 'block';

        const totalMeta = targetUsers.reduce((sum, u) => sum + getUserMeta(u), 0);
        const totalAbonado = targetUsers.reduce((sum, u) => sum + getUserAbonado(u), 0);
        const totalPendiente = targetUsers.reduce((sum, u) => sum + Math.max(0, getUserMeta(u) - getUserAbonado(u)), 0);

        if (salesEl) salesEl.textContent = formatCOP(totalMeta);
        if (paidEl) paidEl.textContent = formatCOP(totalAbonado);
        if (pendingEl) pendingEl.textContent = formatCOP(totalPendiente);
    }
}

// Renderizado de usuarios
function renderUsers() {
    const searchTerm = searchInput.value.toLowerCase().trim();
    const now = new Date();

    let filtered = users.filter(u => {
        const sec = getUserSection(u);
        const matchesSection = activeSection === 'total'
            ? (sec === 'clientes_path' || sec === 'clientes_isac')
            : sec === activeSection;
        const matchesSearch = !searchTerm || (u.usuario && u.usuario.toLowerCase().includes(searchTerm));
        // No aplicar filtro de cobro en VIP
        const matchesCobro = activeSection === 'vip' ? true : (
            cobroFilter === 'all'
            || (cobroFilter === 'falta' ? getCobroEstado(u) !== 'pago' : getCobroEstado(u) === cobroFilter)
        );
        return matchesSection && matchesSearch && matchesCobro;
    });

    // Ordenar: pagados primero en Path, Isac y Total
    if (activeSection === 'clientes_path' || activeSection === 'clientes_isac' || activeSection === 'total') {
        filtered.sort((a, b) => {
            const estadoA = getCobroEstado(a);
            const estadoB = getCobroEstado(b);
            // Pagados primero, luego parcial, luego debe
            const order = { 'pago': 0, 'parcial': 1, 'debe': 2 };
            const orderA = order[estadoA] ?? 2;
            const orderB = order[estadoB] ?? 2;
            if (orderA !== orderB) return orderA - orderB;
            // Si mismo estado, mantener orden original (created_at desc)
            return new Date(b.created_at) - new Date(a.created_at);
        });
    }

    if (filtered.length === 0) {
        const secLabel = activeSection === 'clientes_isac'
            ? 'Clientes Isac'
            : (activeSection === 'total' ? 'Total' : (activeSection === 'vip' ? 'VIP 💎' : 'Clientes Path'));
        const filtroLabel = activeSection === 'vip' ? '' : (
            cobroFilter === 'falta'
            ? ' que todavía no cumplen la meta'
            : (cobroFilter === 'pago' ? ' que ya pagaron' : '')
        );
        let colspan = 12;
        if (activeSection === 'vip') colspan = 9;
        else if (activeSection === 'total') colspan = 10;
        usersTableBody.innerHTML = `<tr><td colspan="${colspan}" style="text-align:center; padding:30px; color:#64748b;">No se encontraron licencias en ${secLabel}${filtroLabel}</td></tr>`;
        return;
    }

    usersTableBody.innerHTML = filtered.map(u => {
        const isExpired = new Date(u.fecha_expiracion) <= now;
        const totalClasses = countTotalClasses(u.horario_activacion);

        const esPrueba15Min = u.plan && u.plan.toLowerCase().includes('minuto');

        let statusBadge = '';
        if (isExpired) {
            statusBadge = '<span class="badge expired">Expirada</span>';
        } else if (u.estado === 'activo') {
            if (!esPrueba15Min && totalClasses === 0 && getUserSection(u) !== 'vip') {
                statusBadge = '<span class="badge" style="background:#fef2f2; color:#dc2626; border:1px solid #fecaca;">⚠️ Sin horario</span>';
            } else {
                statusBadge = '<span class="badge active">✅ Activa</span>';
            }
        } else {
            statusBadge = '<span class="badge inactive">❌ Inactiva</span>';
        }

        const isOnline = u.device_id && u.ultimo_latido && (now - new Date(u.ultimo_latido)) < 70 * 1000;
        const sessionCell = isOnline
            ? `<div style="display:inline-flex; align-items:center; gap:5px;">
                <span class="badge active" style="font-size:11px;">🟢 En línea</span>
                <button type="button" class="btn btn-secondary btn-sm" onclick="liberarSesionUsuario('${u.id}', '${escapeHtml(u.usuario || '')}')" title="Desconectar y liberar sesión inmediatamente" style="padding:2px 5px; font-size:10px; cursor:pointer;">🔄 Liberar</button>
               </div>`
            : `<span class="badge inactive" style="opacity:0.7; font-size:11px;">⚪ Libre</span>`;

        const isVipSection = activeSection === 'vip';
        const isTotalSection = activeSection === 'total';
        const showPaymentColumns = !isVipSection && !isTotalSection;
        const estadoPago = getCobroEstado(u);
        const pagoBadge = estadoPago === 'pago'
            ? '<span class="badge active" style="background:#dcfce7; color:#166534;">🟢 Pagó</span>'
            : (estadoPago === 'parcial' ? '<span class="badge" style="background:#fef3c7; color:#92400e;">🟠 Parcial</span>' : '<span class="badge" style="background:#fee2e2; color:#991b1b;">🔴 Debe</span>');

        return `
            <tr>
                <td><strong>${escapeHtml(u.usuario || '')}</strong></td>
                <td>${renderOperadorCell(u)}</td>
                <td>${renderPasswordCell(u)}</td>
                ${showPaymentColumns ? `<td>${renderPriceCell(u)}</td>` : ''}
                ${showPaymentColumns ? `<td>${renderPaymentCell(u)}</td>` : ''}
                ${showPaymentColumns ? `<td>${renderEnviadoCell(u)}</td>` : ''}
                ${isTotalSection ? `<td>${pagoBadge}</td>` : ''}
                <td><span class="badge">${escapeHtml(u.plan || 'Horario semanal')}</span></td>
                <td>
                    ${formatDate(u.fecha_expiracion)}
                    ${isExpired ? '<div style="font-size:11px; color:#ef4444; font-weight:600;">(Vencida)</div>' : ''}
                </td>
                <td>${renderScheduleCell(u, totalClasses)}</td>
                <td>${sessionCell}</td>
                <td>${statusBadge}</td>
                <td class="row-actions">
                    ${u.estado === 'activo'
                        ? `<button class="btn btn-action-pause btn-sm" onclick="toggleStatus('${u.id}', 'inactivo')">Pausar</button>`
                        : `<button class="btn btn-action-activate btn-sm" onclick="toggleStatus('${u.id}', 'activo')">Activar</button>`}
                    <button class="btn btn-action-delete btn-sm" onclick="deleteUser('${u.id}', '${escapeHtml(u.usuario)}')">Borrar</button>
                </td>
            </tr>
        `;
    }).join('');
}

// Liberar sesión activa de un usuario
window.liberarSesionUsuario = async (id, username) => {
    if (!confirm(`¿Deseas liberar la sesión de "${username}" para que pueda volver a iniciar sesión o marcarse como libre?`)) return;

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({
                device_id: null,
                ultimo_latido: null,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) {
            alert("Error al liberar sesión: " + error.message);
        } else {
            await loadUsers();
        }
    } catch (e) {
        alert("Error de conexión al liberar sesión");
    }
};

function countTotalClasses(horario) {
    if (!horario || typeof horario !== 'object') return 0;
    const unique = new Set();
    for (const day in horario) {
        if (Array.isArray(horario[day])) {
            horario[day].forEach(cls => {
                if (cls && cls.asignatura) {
                    const name = cls.asignatura.trim().toUpperCase();
                    if (name) unique.add(name);
                }
            });
        }
    }
    return unique.size;
}

function renderScheduleCell(u, totalClasses) {
    const isVip = getUserSection(u) === 'vip' || (u.plan && u.plan.toLowerCase().includes('vip'));
    if (isVip) {
        return `<span class="badge" style="background:#eff6ff; color:#1d4ed8; border:1px solid #93c5fd; font-weight:700; font-size:11px; padding:4px 8px;">💎 Ilimitado (24/7)</span>`;
    }
    const esPrueba15Min = u.plan && u.plan.toLowerCase().includes('minuto');
    if (totalClasses > 0) {
        return `
            <button class="btn btn-secondary btn-sm" onclick="openScheduleEditor('${u.id}')" style="display:inline-flex; align-items:center; gap:5px;">
                <span>📅 Horario</span>
                <span class="badge active" style="font-size:10px; padding:2px 6px;">${totalClasses}</span>
            </button>
        `;
    }
    if (esPrueba15Min) {
        return `<span style="color:#64748b; font-size:12px;">⚡ Sin horario (15 min)</span>`;
    }
    return `
        <button class="btn btn-secondary btn-sm" onclick="openScheduleEditor('${u.id}')" style="background:#fef2f2; border:1px solid #fecaca; color:#dc2626; font-size:11px; font-weight:600;" title="Sin materias configuradas. Estará bloqueado hasta que le asignes horario.">
            <span>⚠️ Sin materias (Bloqueado)</span>
        </button>
    `;
}

// Alternar estado activo/inactivo
window.toggleStatus = async (id, nuevoEstado) => {
    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({ estado: nuevoEstado, updated_at: new Date().toISOString() })
            .eq('id', id);

        if (error) alert("Error actualizando estado: " + error.message);
        else await loadUsers();
    } catch (e) {
        alert("Error de conexión");
    }
};

// Borrar usuario
window.deleteUser = async (id, username) => {
    if (!confirm(`¿Estás seguro de eliminar permanentemente la licencia de "${username}"?`)) return;

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .delete()
            .eq('id', id);

        if (error) alert("Error eliminando: " + error.message);
        else await loadUsers();
    } catch (e) {
        alert("Error de conexión");
    }
};

// ==========================================
// GESTIÓN DE CONTRASEÑA (VER Y MODIFICAR)
// ==========================================

function renderPasswordCell(u) {
    const pass = escapeHtml(u.password || '');
    return `
        <div style="display:inline-flex; align-items:center; gap:5px;">
            <span id="pass-display-${u.id}" data-masked="true" style="font-family:monospace; font-size:12px; background:#f8fafc; padding:3px 8px; border-radius:4px; border:1px solid #cbd5e1; min-width:70px; display:inline-block; text-align:center; color:#334155;">••••••••</span>
            <button type="button" class="btn btn-secondary btn-sm" onclick="togglePasswordVisibility('${u.id}', '${pass}')" title="Ver / Ocultar contraseña" style="padding:3px 6px; font-size:11px; cursor:pointer;">
                👁️
            </button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="openPasswordModal('${u.id}', '${escapeHtml(u.usuario || '')}', '${pass}')" title="Modificar contraseña" style="padding:3px 6px; font-size:11px; cursor:pointer;">
                ✏️
            </button>
        </div>
    `;
}

window.togglePasswordVisibility = (id, actualPass) => {
    const span = document.getElementById(`pass-display-${id}`);
    if (!span) return;
    const isMasked = span.dataset.masked === 'true';
    if (isMasked) {
        span.textContent = actualPass;
        span.dataset.masked = 'false';
        span.style.background = '#fef3c7';
        span.style.color = '#92400e';
        span.style.fontWeight = 'bold';
    } else {
        span.textContent = '••••••••';
        span.dataset.masked = 'true';
        span.style.background = '#f8fafc';
        span.style.color = '#334155';
        span.style.fontWeight = 'normal';
    }
};

const passwordModal = document.getElementById('password-modal');
const passwordModalForm = document.getElementById('password-modal-form');

window.openPasswordModal = (id, username, currentPass) => {
    document.getElementById('edit-pass-user-id').value = id;
    document.getElementById('edit-pass-username').value = username;
    const inputPass = document.getElementById('edit-pass-newpass');
    inputPass.value = currentPass;
    showMessage("password-modal-message", "", "");
    passwordModal.classList.remove('hidden');
    setTimeout(() => inputPass.focus(), 100);
};

window.closePasswordModal = () => {
    passwordModal.classList.add('hidden');
    passwordModalForm.reset();
};

passwordModalForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-pass-user-id').value;
    const newPass = document.getElementById('edit-pass-newpass').value.trim();

    if (!newPass) {
        showMessage("password-modal-message", "La contraseña no puede estar vacía", "error");
        return;
    }

    showMessage("password-modal-message", "Guardando contraseña...", "");

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({ password: newPass, updated_at: new Date().toISOString() })
            .eq('id', id);

        if (error) {
            showMessage("password-modal-message", "Error al actualizar: " + error.message, "error");
            return;
        }

        closePasswordModal();
        await loadUsers();
    } catch (err) {
        showMessage("password-modal-message", "Error de conexión", "error");
    }
});

// ==========================================
// GESTIÓN DE PRECIO (MODIFICAR PRECIO)
// ==========================================
const priceModal = document.getElementById('price-modal');
const priceModalForm = document.getElementById('price-modal-form');

window.openPriceModal = (id, username, currentPrice) => {
    document.getElementById('edit-price-user-id').value = id;
    document.getElementById('edit-price-username').value = username;
    const inputPrice = document.getElementById('edit-price-val');
    inputPrice.value = currentPrice || 0;
    showMessage("price-modal-message", "", "");
    priceModal.classList.remove('hidden');
    setTimeout(() => inputPrice.focus(), 100);
};

window.closePriceModal = () => {
    priceModal.classList.add('hidden');
    priceModalForm.reset();
};

priceModalForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-price-user-id').value;
    const rawPrice = document.getElementById('edit-price-val').value.trim();
    if (rawPrice === '' || !/^\$?\s*[\d.,\s]+$/.test(rawPrice)) {
        showMessage("price-modal-message", "Ingresa una meta válida (ej: 0, 25000, 45500)", "error");
        return;
    }
    const newPrice = parsePriceInput(rawPrice);

    const user = users.find(x => x.id === id);
    if (!user) return;

    const updatedHorario = materializeBilling(user);
    updatedHorario._meta = newPrice;
    applyPagoFlag(updatedHorario);

    showMessage("price-modal-message", "Guardando meta...", "");

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({
                horario_activacion: updatedHorario,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) {
            showMessage("price-modal-message", "Error al actualizar la meta: " + error.message, "error");
            return;
        }

        closePriceModal();
        await loadUsers();
    } catch (err) {
        showMessage("price-modal-message", "Error de conexión", "error");
    }
});

// ==========================================
// COBRO POR PARTES
// ==========================================
const cobroModal = document.getElementById('cobro-modal');
const cobroAbonoForm = document.getElementById('cobro-abono-form');
const cobroMetaForm = document.getElementById('cobro-meta-form');

function formatAbonoFecha(iso) {
    if (!iso) return 'Registrado antes';
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function renderCobroModal() {
    if (!cobroDraft) return;
    const horario = cobroDraft.horario;
    const meta = Number(horario._meta) || 0;
    const abonos = horario._abonos || [];
    const abonado = abonos.reduce((sum, a) => sum + (Number(a.monto) || 0), 0);
    const falta = Math.max(0, meta - abonado);
    const cumplida = abonado >= meta;

    const usernameEl = document.getElementById('cobro-username');
    if (usernameEl) usernameEl.textContent = cobroDraft.username || '';

    const resumen = document.getElementById('cobro-resumen');
    if (resumen) {
        resumen.innerHTML = cumplida
            ? `<div style="background:#f0fdf4; color:#166534; border:1px solid #86efac; border-radius:8px; padding:10px 12px; font-weight:700;">Pagó · ${formatCOP(abonado)} de ${formatCOP(meta)}</div>`
            : `<div style="background:#fff7ed; color:#9a3412; border:1px solid #fdba74; border-radius:8px; padding:10px 12px; font-weight:700;">Falta ${formatCOP(falta)} · ${formatCOP(abonado)} de ${formatCOP(meta)}</div>`;
    }

    const metaInput = document.getElementById('cobro-meta');
    if (metaInput && document.activeElement !== metaInput) metaInput.value = meta;

    const lista = document.getElementById('cobro-lista');
    if (lista) {
        if (abonos.length === 0) {
            lista.innerHTML = '<div style="color:#64748b; font-size:13px;">Todavía no hay abonos.</div>';
        } else {
            lista.innerHTML = abonos.map((a, index) => `
                <div class="cobro-abono-row">
                    <div>
                        <strong>${formatCOP(a.monto)}</strong>
                        <div style="font-size:11px; color:#64748b;">${formatAbonoFecha(a.fecha)}</div>
                    </div>
                    <button type="button" class="btn btn-action-delete btn-sm" onclick="removeAbono(${index})">Quitar</button>
                </div>
            `).join('');
        }
    }
}

async function persistCobroDraft(successMessage) {
    if (!cobroDraft) return false;
    applyPagoFlag(cobroDraft.horario);
    const user = users.find(x => x.id === cobroDraft.id);
    if (user) user.horario_activacion = cobroDraft.horario;
    renderCobroModal();
    renderUsers();
    updateStats();

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({
                horario_activacion: cobroDraft.horario,
                updated_at: new Date().toISOString()
            })
            .eq('id', cobroDraft.id);

        if (error) {
            showMessage("cobro-modal-message", "Error al guardar: " + error.message, "error");
            await loadUsers();
            return false;
        }
        if (successMessage) showMessage("cobro-modal-message", successMessage, "success");
        return true;
    } catch (e) {
        showMessage("cobro-modal-message", "Error de conexión", "error");
        await loadUsers();
        return false;
    }
}

window.openCobroModal = (id) => {
    const user = users.find(x => x.id === id);
    if (!user || !cobroModal) return;
    cobroDraft = {
        id,
        username: user.usuario || '',
        horario: materializeBilling(user)
    };
    const abonoInput = document.getElementById('cobro-abono');
    if (abonoInput) abonoInput.value = '';
    showMessage("cobro-modal-message", "", "");
    renderCobroModal();
    cobroModal.classList.remove('hidden');
    setTimeout(() => abonoInput && abonoInput.focus(), 80);
};

window.closeCobroModal = () => {
    if (cobroModal) cobroModal.classList.add('hidden');
    cobroDraft = null;
};

window.removeAbono = async (index) => {
    if (!cobroDraft || !Array.isArray(cobroDraft.horario._abonos)) return;
    cobroDraft.horario._abonos.splice(index, 1);
    await persistCobroDraft("");
};

cobroAbonoForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cobroDraft) return;
    const raw = document.getElementById('cobro-abono')?.value.trim() || '';
    if (!raw || !/^\$?\s*[\d.,\s]+$/.test(raw)) {
        showMessage("cobro-modal-message", "Escribe el valor del abono", "error");
        return;
    }
    const monto = parsePriceInput(raw);
    if (monto <= 0) {
        showMessage("cobro-modal-message", "El abono tiene que ser mayor que 0", "error");
        return;
    }
    if (!Array.isArray(cobroDraft.horario._abonos)) cobroDraft.horario._abonos = [];
    cobroDraft.horario._abonos.push({ monto, fecha: new Date().toISOString() });
    document.getElementById('cobro-abono').value = '';
    await persistCobroDraft("Abono sumado");
});

cobroMetaForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cobroDraft) return;
    const raw = document.getElementById('cobro-meta')?.value.trim() || '';
    if (raw === '' || !/^\$?\s*[\d.,\s]+$/.test(raw)) {
        showMessage("cobro-modal-message", "Escribe una meta válida", "error");
        return;
    }
    cobroDraft.horario._meta = parsePriceInput(raw);
    await persistCobroDraft("Meta actualizada");
});

searchInput.addEventListener('input', renderUsers);

// ==========================================
// MODAL CREAR LICENCIA: 15 MIN, HORARIO SEMANAL O VIP
// ==========================================

const radioTest = document.getElementById('radio-type-test');
const radioSchedule = document.getElementById('radio-type-schedule');
const radioVip = document.getElementById('radio-type-vip');
const cardTest = document.getElementById('card-type-test');
const cardSchedule = document.getElementById('card-type-schedule');
const cardVip = document.getElementById('card-type-vip');
const testBox = document.getElementById('test-info-box');
const vipBox = document.getElementById('vip-info-box');
const scheduleSection = document.getElementById('schedule-quizzes-section');

function updateLicenseTypeUI() {
    if (radioTest && radioTest.checked) {
        if (cardTest) cardTest.classList.add('active');
        if (cardSchedule) cardSchedule.classList.remove('active');
        if (cardVip) cardVip.classList.remove('active');
        if (testBox) testBox.classList.remove('hidden');
        if (vipBox) vipBox.classList.add('hidden');
        if (scheduleSection) scheduleSection.classList.add('hidden');
    } else if (radioVip && radioVip.checked) {
        if (cardTest) cardTest.classList.remove('active');
        if (cardSchedule) cardSchedule.classList.remove('active');
        if (cardVip) cardVip.classList.add('active');
        if (testBox) testBox.classList.add('hidden');
        if (vipBox) vipBox.classList.remove('hidden');
        if (scheduleSection) scheduleSection.classList.add('hidden');

        // Valores automáticos para VIP
        const userPriceEl = document.getElementById('user-price');
        if (userPriceEl) userPriceEl.value = '0';
        const paidFullEl = document.getElementById('user-paid-full');
        if (paidFullEl) paidFullEl.checked = true;
        const abonoWrap = document.getElementById('user-abono-wrap');
        if (abonoWrap) abonoWrap.classList.add('hidden');
        const userSectionEl = document.getElementById('user-section');
        if (userSectionEl && userSectionEl.value !== 'vip') userSectionEl.value = 'vip';
    } else {
        if (cardTest) cardTest.classList.remove('active');
        if (cardSchedule) cardSchedule.classList.add('active');
        if (cardVip) cardVip.classList.remove('active');
        if (testBox) testBox.classList.add('hidden');
        if (vipBox) vipBox.classList.add('hidden');
        if (scheduleSection) scheduleSection.classList.remove('hidden');
        generateScheduleTable();
    }
}

if (radioTest) radioTest.addEventListener('change', updateLicenseTypeUI);
if (radioSchedule) radioSchedule.addEventListener('change', updateLicenseTypeUI);
if (radioVip) radioVip.addEventListener('change', updateLicenseTypeUI);

document.getElementById('user-section')?.addEventListener('change', (e) => {
    if (e.target.value === 'vip' && radioVip) {
        radioVip.checked = true;
        updateLicenseTypeUI();
    }
});

document.getElementById('user-paid-full')?.addEventListener('change', (e) => {
    const wrap = document.getElementById('user-abono-wrap');
    if (wrap) wrap.classList.toggle('hidden', e.target.checked);
});

createUserBtn.addEventListener('click', () => {
    userModalForm.reset();
    document.querySelectorAll('#schedule-table input.schedule-cell-input').forEach(i => {
        i.value = '';
        updateCellVisual(i);
    });

    const userSectionEl = document.getElementById('user-section');
    if (userSectionEl) {
        userSectionEl.value = activeSection === 'total' ? 'clientes_path' : activeSection;
    }

    const paidFullEl = document.getElementById('user-paid-full');
    if (paidFullEl) paidFullEl.checked = true;
    const abonoWrap = document.getElementById('user-abono-wrap');
    if (abonoWrap) abonoWrap.classList.add('hidden');
    const abonoEl = document.getElementById('user-abono');
    if (abonoEl) abonoEl.value = '';

    const userEnviadoEl = document.getElementById('user-enviado');
    if (userEnviadoEl) userEnviadoEl.value = 'no';

    if (activeSection === 'vip') {
        if (radioVip) radioVip.checked = true;
        const userPriceEl = document.getElementById('user-price');
        if (userPriceEl) userPriceEl.value = '0';
    } else {
        if (radioTest) radioTest.checked = true;
    }
    updateLicenseTypeUI();

    userModal.classList.remove('hidden');
    showMessage("user-modal-message", "", "");
});

cancelUserModal.addEventListener('click', () => {
    userModal.classList.add('hidden');
});

// Guardar nueva licencia
userModalForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const username = document.getElementById('user-username').value.trim();
    const password = document.getElementById('user-password').value.trim();
    const userSection = document.getElementById('user-section')?.value || 'clientes_path';
    const userPrice = parsePriceInput(document.getElementById('user-price')?.value);
    const paidFull = document.getElementById('user-paid-full')?.checked !== false;
    const abonoInicial = parsePriceInput(document.getElementById('user-abono')?.value);
    const userEnviado = (document.getElementById('user-enviado')?.value || 'no') === 'si';

    if (!username || !password) {
        showMessage("user-modal-message", "Ingresa usuario y contraseña", "error");
        return;
    }

    const licenseType = document.querySelector('input[name="license-type-radio"]:checked')?.value || 'test';

    let planNombre = '';
    let expiracion = new Date();
    let horario = {};

    if (licenseType === 'test') {
        planNombre = '15 minutos (Prueba)';
        expiracion = new Date(Date.now() + 15 * 60 * 1000);
        horario = {};
    } else if (licenseType === 'vip' || userSection === 'vip') {
        planNombre = 'VIP Ilimitado (24/7)';
        expiracion = new Date('2099-12-31T23:59:59Z');
        horario = {};
        SCHEDULE_DAYS.forEach(day => {
            horario[day.key] = [{ hora: '00:00 - 24:00', asignatura: 'VIP ILIMITADO' }];
        });
    } else {
        planNombre = 'Horario semanal';
        expiracion.setFullYear(expiracion.getFullYear() + 1);

        const inputs = document.querySelectorAll('#schedule-table input.schedule-cell-input');
        horario = {};

        inputs.forEach(input => {
            const val = input.value.trim().toUpperCase();
            if (val) {
                const day = input.dataset.day;
                const dbHour = input.dataset.dbHour;
                if (!horario[day]) horario[day] = [];
                horario[day].push({ hora: dbHour, asignatura: val });
            }
        });

        if (Object.keys(horario).length === 0) {
            showMessage("user-modal-message", "Escribe al menos una materia en el horario de clases antes de crear la licencia", "error");
            return;
        }
    }

    const abonos = [];
    if (paidFull) {
        if (userPrice > 0) abonos.push({ monto: userPrice, fecha: new Date().toISOString() });
    } else if (abonoInicial > 0) {
        abonos.push({ monto: abonoInicial, fecha: new Date().toISOString() });
    }

    horario._precio = userPrice;
    horario._meta = userPrice;
    horario._abonos = abonos;
    horario._seccion = userSection;
    horario._pago = abonos.reduce((sum, a) => sum + a.monto, 0) >= userPrice ? 'pago' : 'no_pago';
    horario._enviado = userEnviado;

    showMessage("user-modal-message", "Creando licencia...", "");

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .insert({
                usuario: username,
                password: password,
                plan: planNombre,
                fecha_expiracion: expiracion.toISOString(),
                horario_activacion: horario,
                estado: 'activo',
                ultimo_latido: null,
                device_id: null
            });

        if (error) {
            showMessage("user-modal-message", error.message || "Error al crear", "error");
            return;
        }

        userModal.classList.add('hidden');
        await loadUsers();
    } catch (e) {
        showMessage("user-modal-message", "Error de conexión", "error");
    }
});

// ==========================================
// CONFIGURACIÓN Y GENERADOR DEL HORARIO (PORTAL UNIVERSITARIO)
// ==========================================

const SCHEDULE_DAYS = [
    { key: 'lunes', label: 'Lunes' },
    { key: 'martes', label: 'Martes' },
    { key: 'miércoles', label: 'Miércoles' },
    { key: 'jueves', label: 'Jueves' },
    { key: 'viernes', label: 'Viernes' },
    { key: 'sábado', label: 'Sábado' },
    { key: 'domingo', label: 'Domingo' }
];

function getScheduleHours() {
    const list = [];
    for (let h = 6; h <= 23; h++) {
        const nextH = (h + 1) % 24;
        const period1 = h < 12 ? 'am' : 'pm';
        const h12_1 = h % 12 === 0 ? 12 : h % 12;
        const period2 = (h + 1) < 12 || (h + 1) === 24 ? 'am' : 'pm';
        const h12_2 = nextH % 12 === 0 ? 12 : nextH % 12;

        const displayLabel = `${String(h12_1).padStart(2, '0')} ${period1} - ${String(h12_2).padStart(2, '0')} ${period2}`;
        const dbHour = `${String(h).padStart(2, '0')}:00 - ${String(h + 1).padStart(2, '0')}:00`;

        list.push({
            startH: h,
            display: displayLabel,
            dbHour: dbHour
        });
    }
    return list;
}

function updateCellVisual(input) {
    if (input.value) {
        input.value = input.value.toUpperCase();
    }
    const td = input.closest('td');
    if (input.value && input.value.trim() !== '') {
        input.classList.add('filled');
        if (td) td.classList.add('has-class');
    } else {
        input.classList.remove('filled');
        if (td) td.classList.remove('has-class');
    }
}

// Generar tabla en Modal de Creación
function generateScheduleTable() {
    const tbody = document.getElementById('schedule-table-body');
    if (!tbody || tbody.children.length > 0) return;

    tbody.innerHTML = '';
    const hours = getScheduleHours();

    hours.forEach(item => {
        const row = document.createElement('tr');
        const hourCell = document.createElement('td');
        hourCell.className = 'cell-hora';
        hourCell.textContent = item.display;
        row.appendChild(hourCell);

        SCHEDULE_DAYS.forEach(day => {
            const cell = document.createElement('td');
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'schedule-cell-input';
            input.placeholder = '--';
            input.dataset.day = day.key;
            input.dataset.dbHour = item.dbHour;
            input.dataset.display = item.display;

            input.addEventListener('input', () => {
                input.value = input.value.toUpperCase();
                updateCellVisual(input);
                updateCreateCounter();
            });

            cell.appendChild(input);
            row.appendChild(cell);
        });

        tbody.appendChild(row);
    });

    updateCreateCounter();
}

function updateCreateCounter() {
    const counterEl = document.getElementById('create-schedule-counter');
    if (!counterEl) return;
    const inputs = document.querySelectorAll('#schedule-table input.schedule-cell-input');
    const unique = new Set();
    inputs.forEach(input => {
        const val = input.value.trim().toUpperCase();
        if (val) unique.add(val);
    });
    const count = unique.size;
    counterEl.textContent = `${count} ${count === 1 ? 'materia asignada' : 'materias asignadas'}`;
}

document.getElementById('btn-clear-schedule')?.addEventListener('click', () => {
    document.querySelectorAll('#schedule-table input.schedule-cell-input').forEach(i => {
        i.value = '';
        updateCellVisual(i);
    });
    updateCreateCounter();
});

// ==========================================
// MODAL EDITOR DE HORARIO EXISTENTE
// ==========================================

let currentEditingUserId = null;

window.openScheduleEditor = (id) => {
    const u = users.find(x => x.id === id);
    if (!u) return;

    currentEditingUserId = id;
    document.getElementById('schedule-modal-title').textContent = `📅 Horario: ${u.usuario}`;
    buildEditScheduleTable(u.horario_activacion);
    document.getElementById('schedule-modal').classList.remove('hidden');
    showMessage("schedule-modal-message", "", "");
};

window.closeScheduleModal = () => {
    document.getElementById('schedule-modal').classList.add('hidden');
    currentEditingUserId = null;
};

function buildEditScheduleTable(existingSchedule) {
    const tbody = document.getElementById('edit-schedule-table-body');
    tbody.innerHTML = '';

    const hours = getScheduleHours();

    hours.forEach(item => {
        const row = document.createElement('tr');
        const hourCell = document.createElement('td');
        hourCell.className = 'cell-hora';
        hourCell.textContent = item.display;
        row.appendChild(hourCell);

        SCHEDULE_DAYS.forEach(day => {
            const cell = document.createElement('td');
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'schedule-cell-input';
            input.placeholder = '--';
            input.dataset.day = day.key;
            input.dataset.dbHour = item.dbHour;
            input.dataset.display = item.display;

            // Buscar si ya tiene materia en este bloque
            const dayList = existingSchedule ? (existingSchedule[day.key] || existingSchedule[day.key.normalize("NFD").replace(/[\u0300-\u036f]/g, "")]) : null;
            if (Array.isArray(dayList)) {
                const match = dayList.find(cls => {
                    if (!cls || !cls.hora) return false;
                    return cls.hora.startsWith(String(item.startH).padStart(2, '0')) ||
                           cls.hora === item.display ||
                           cls.hora === item.dbHour;
                });
                if (match && match.asignatura) {
                    input.value = match.asignatura.toUpperCase();
                }
            }

            input.addEventListener('input', () => {
                input.value = input.value.toUpperCase();
                updateCellVisual(input);
                updateEditCounter();
            });

            updateCellVisual(input);
            cell.appendChild(input);
            row.appendChild(cell);
        });

        tbody.appendChild(row);
    });

    updateEditCounter();
}

function updateEditCounter() {
    const counterEl = document.getElementById('edit-schedule-counter');
    if (!counterEl) return;
    const inputs = document.querySelectorAll('#edit-schedule-table input.schedule-cell-input');
    const unique = new Set();
    inputs.forEach(input => {
        const val = input.value.trim().toUpperCase();
        if (val) unique.add(val);
    });
    const count = unique.size;
    counterEl.textContent = `${count} ${count === 1 ? 'materia asignada' : 'materias asignadas'}`;
}

window.clearEditScheduleTable = () => {
    document.querySelectorAll('#edit-schedule-table input.schedule-cell-input').forEach(i => {
        i.value = '';
        updateCellVisual(i);
    });
    updateEditCounter();
};

window.saveUserSchedule = async () => {
    if (!currentEditingUserId) return;

    const inputs = document.querySelectorAll('#edit-schedule-table input.schedule-cell-input');
    const schedule = {};

    inputs.forEach(input => {
        const val = input.value.trim().toUpperCase();
        if (val) {
            const day = input.dataset.day;
            const hour = input.dataset.dbHour;
            if (!schedule[day]) schedule[day] = [];
            schedule[day].push({ hora: hour, asignatura: val });
        }
    });

    const existingUser = users.find(x => x.id === currentEditingUserId);
    copyPrivateFields(existingUser && existingUser.horario_activacion, schedule);

    try {
        const { error } = await supabaseClient
            .from('usuarios_app')
            .update({
                horario_activacion: schedule,
                updated_at: new Date().toISOString()
            })
            .eq('id', currentEditingUserId);

        if (error) {
            showMessage("schedule-modal-message", "Error guardando: " + error.message, "error");
            return;
        }

        closeScheduleModal();
        await loadUsers();
    } catch (e) {
        showMessage("schedule-modal-message", "Error de conexión", "error");
    }
};

// ==========================================
// CAPTURA / FOTO DEL HORARIO (HTML2CANVAS)
// ==========================================

window.downloadSchedulePhoto = async () => {
    const card = document.querySelector('#schedule-modal .schedule-table-card');
    if (!card) return;

    if (typeof html2canvas === 'undefined') {
        alert("La librería de captura aún está cargando. Intenta de nuevo en unos segundos.");
        return;
    }

    const btn = document.getElementById('btn-screenshot-schedule');
    const originalText = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = '⏳ Generando...';

    try {
        // Clonar la tarjeta fuera de pantalla para renderizarla completa y sin barras de scroll
        const clone = card.cloneNode(true);
        clone.style.position = 'fixed';
        clone.style.top = '-99999px';
        clone.style.left = '-99999px';
        clone.style.width = '1000px';
        clone.style.maxHeight = 'none';
        clone.style.height = 'auto';
        clone.style.zIndex = '-1000';
        clone.style.background = '#ffffff';

        // Remover botones dentro del banner del clon para que salga limpia
        clone.querySelectorAll('button').forEach(b => b.remove());

        const cloneContainer = clone.querySelector('.schedule-table-container');
        if (cloneContainer) {
            cloneContainer.style.maxHeight = 'none';
            cloneContainer.style.overflow = 'visible';
            cloneContainer.style.height = 'auto';
            cloneContainer.style.border = 'none';
        }

        // Reemplazar inputs por divs con texto nítido en el clon
        const originalInputs = card.querySelectorAll('input.schedule-cell-input');
        const cloneInputs = clone.querySelectorAll('input.schedule-cell-input');
        cloneInputs.forEach((clonedInput, index) => {
            const orig = originalInputs[index];
            const val = orig ? orig.value.trim().toUpperCase() : '';
            const parentTd = clonedInput.closest('td');

            const div = document.createElement('div');
            div.style.width = '100%';
            div.style.minHeight = '46px';
            div.style.display = 'flex';
            div.style.alignItems = 'center';
            div.style.justifyContent = 'center';
            div.style.padding = '4px';
            div.style.fontSize = '11px';
            div.style.fontWeight = 'bold';
            div.style.lineHeight = '1.2';
            div.style.textAlign = 'center';

            if (val) {
                div.textContent = val;
                div.style.color = '#801424';
                div.style.backgroundColor = '#E8EEF7';
                if (parentTd) parentTd.style.backgroundColor = '#E8EEF7';
            } else {
                div.textContent = '--';
                div.style.color = '#cbd5e1';
                div.style.fontWeight = 'normal';
                if (parentTd) parentTd.style.backgroundColor = '#ffffff';
            }
            clonedInput.parentNode.replaceChild(div, clonedInput);
        });

        // Título personalizado con el nombre del usuario
        const username = document.getElementById('schedule-modal-title')?.textContent?.replace('📅 Horario:', '')?.trim() || 'Alumno';
        const cloneBannerTitle = clone.querySelector('.schedule-table-banner span');
        if (cloneBannerTitle) {
            cloneBannerTitle.textContent = `📚 Horario de Clases - ${username}`;
        }

        document.body.appendChild(clone);

        // Captura con html2canvas en escala 2 (alta resolución)
        const canvas = await html2canvas(clone, {
            backgroundColor: '#ffffff',
            scale: 2,
            useCORS: true,
            logging: false,
            windowWidth: 1024
        });

        document.body.removeChild(clone);

        // 1. Descargar imagen PNG
        const image = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `Horario_${username.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
        link.href = image;
        link.click();

        // 2. Intentar copiar al portapapeles para pegar directo en WhatsApp/Telegram (Ctrl + V)
        if (navigator.clipboard && window.ClipboardItem) {
            canvas.toBlob(blob => {
                if (blob) {
                    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).catch(() => {});
                }
            });
        }
    } catch (err) {
        console.error('Error generando foto:', err);
        alert('Error generando la foto del horario: ' + err.message);
    } finally {
        if (btn) btn.innerHTML = originalText;
    }
};

// Utilidades
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleString('es-CO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}
