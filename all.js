document.addEventListener('DOMContentLoaded', () => {
    const taskInput = document.getElementById('taskInput');
    const taskDate = document.getElementById('taskDate');
    const addBtn = document.getElementById('addBtn');
    const todoList = document.getElementById('todoList');
    const completedCountEl = document.getElementById('completedCount');
    const totalCountEl = document.getElementById('totalCount');
    const progressBar = document.getElementById('progressBar');
    const clearAllBtn = document.getElementById('clearAll');
    const showAllBtn = document.getElementById('showAllBtn');
    const exportBtn = document.getElementById('exportBtn');
    const priorityOptions = document.querySelectorAll('.priority-option');

    // State management
    let tasks = JSON.parse(localStorage.getItem('holographicTasks')) || [];
    let currentPriority = 'Low';

    // Set default date to today
    const today = new Date().toISOString().split('T')[0];
    taskDate.value = today;
    let selectedDate = today;
    let showingAll = false;

    // Pomodoro Timer State
    let activeTimer = null;
    let activeTaskId = null;
    let timeLeft = 0;

    function formatTime(seconds) {
        const m = Math.floor(seconds / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    }

    // Initialize the app
    function init() {
        flatpickr("#inlineCalendar", {
            inline: true,
            defaultDate: "today",
            onChange: function(selectedDates, dateStr, instance) {
                selectedDate = dateStr;
                showingAll = false;
                showAllBtn.classList.remove('active-btn');
                showAllBtn.classList.add('inactive-btn');
                taskDate.value = selectedDate; // Sync input date
                renderTasks();
                updateStats();
            }
        });

        // Initialize SortableJS
        if (typeof Sortable !== 'undefined') {
            todoList.sortableInstance = new Sortable(todoList, {
                animation: 250,
                ghostClass: 'sortable-ghost',
                dragClass: 'sortable-drag',
                easing: "cubic-bezier(0.25, 1, 0.5, 1)",
                forceFallback: true,        // DISABLES HTML5 native drag to allow horizontal swipe on Desktop
                fallbackTolerance: 10,      // 10px tolerance before sorting begins to detect vertical vs horizontal
                filter: ".edit-input",
                preventOnFilter: false,
                onEnd: function () {
                    // Update task 'order' property based on DOM sequence
                    const newOrderIds = Array.from(todoList.children).map(li => Number(li.dataset.id));
                    newOrderIds.forEach((id, index) => {
                        const task = tasks.find(t => t.id === id);
                        if (task) task.order = index;
                    });
                    updateStats(); // Saves the new order state to localstorage
                }
            });
        }

        renderTasks();
        updateStats();
        setupPrioritySelector();
    }

    // Setup priority click events
    function setupPrioritySelector() {
        priorityOptions.forEach(opt => {
            opt.addEventListener('click', () => {
                // Update UI
                priorityOptions.forEach(o => o.classList.remove('active'));
                opt.classList.add('active');
                
                // Update State
                currentPriority = opt.getAttribute('data-priority');
                
                // Haptic feedback simulation if possible
                if (window.navigator.vibrate) window.navigator.vibrate(10);
            });
        });
    }

    // Render tasks to the UI
    function renderTasks() {
        todoList.innerHTML = '';
        
        let dailyTasks = showingAll ? [...tasks] : tasks.filter(t => t.date === selectedDate);

        // Sorting: Uncompleted first, then by user-dragged order, then fallback priority/date
        dailyTasks.sort((a, b) => {
            if (a.completed !== b.completed) return a.completed ? 1 : -1;
            
            // Respect manual drag sorting if it exists
            if (a.order !== undefined && b.order !== undefined) {
                return a.order - b.order;
            }
            
            const priorityMap = { 'High': 1, 'Medium': 2, 'Low': 3 };
            const pDiff = (priorityMap[a.priority] || 3) - (priorityMap[b.priority] || 3);
            if (pDiff !== 0) return pDiff;
            
            return new Date(a.date) - new Date(b.date);
        });

        dailyTasks.forEach((task, index) => {
            const isFocused = (task.id === activeTaskId);
            const focusBtnText = isFocused ? formatTime(timeLeft) : 'FOCUS';
            
            const li = document.createElement('li');
            li.className = `todo-item ${task.completed ? 'completed' : ''} ${isFocused ? 'focus-mode' : ''}`;
            li.dataset.id = task.id;
            li.innerHTML = `
                <div class="swipe-tomorrow-bg">
                    <span style="font-family: 'Anton', sans-serif; font-size: 1.2rem; letter-spacing: 1px;">➦ TOMORROW</span>
                </div>
                <div class="todo-foreground">
                    <div class="checkbox-container">
                        <input type="checkbox" id="check-${task.id}" ${task.completed ? 'checked' : ''} onchange="toggleTask(${task.id}, event)">
                        <label for="check-${task.id}" class="checkmark"></label>
                    </div>
                    <div class="todo-content" onclick="editTask(${task.id}, event)">
                        <span class="todo-text" id="text-${task.id}">${task.text}</span>
                        <div class="todo-meta">
                            <span class="priority-tag tag-${task.priority}">${task.priority}</span>
                            <span class="date-meta">DUE: ${task.date}</span>
                        </div>
                    </div>
                    <button id="focus-${task.id}" class="focus-btn ${isFocused ? 'active' : ''}" onclick="event.stopPropagation(); startFocus(${task.id})">${focusBtnText}</button>
                    <button class="delete-btn" onclick="event.stopPropagation(); deleteTask(${task.id}, event)">&times;</button>
                </div>
            `;
            todoList.appendChild(li);

            // Drag/Swipe Logic
            const foreground = li.querySelector('.todo-foreground');
            const swipeBg = li.querySelector('.swipe-tomorrow-bg');
            let startX = 0, startY = 0;
            let isSwiping = false, isHorizontalLock = null;

            foreground.addEventListener('pointerdown', (e) => {
                if (e.target.closest('.checkbox-container') || e.target.closest('button') || e.target.closest('.edit-input')) return;
                startX = e.clientX;
                startY = e.clientY;
                isSwiping = true;
                isHorizontalLock = null;
                foreground.style.transition = 'none';
                foreground.setPointerCapture(e.pointerId);
            });

            foreground.addEventListener('pointermove', (e) => {
                if (!isSwiping) return;
                let diffX = e.clientX - startX;
                let diffY = e.clientY - startY;

                if (isHorizontalLock === null) {
                    if (Math.abs(diffX) > 10 || Math.abs(diffY) > 10) {
                        isHorizontalLock = Math.abs(diffX) > Math.abs(diffY) && diffX > 0;
                        if (!isHorizontalLock) {
                            isSwiping = false;
                            foreground.style.transition = '';
                            foreground.style.transform = '';
                            swipeBg.style.opacity = '0';
                            foreground.releasePointerCapture(e.pointerId);
                        } else if (todoList.sortableInstance) {
                            todoList.sortableInstance.option("disabled", true);
                        }
                    }
                }

                if (isHorizontalLock) {
                    foreground.style.transform = `translateX(${diffX}px)`;
                    swipeBg.style.opacity = Math.min(1, diffX / 100).toString();
                }
            });

            foreground.addEventListener('pointerup', (e) => {
                if (!isSwiping) return;
                isSwiping = false;
                foreground.releasePointerCapture(e.pointerId);
                foreground.style.transition = '';
                
                if (todoList.sortableInstance) todoList.sortableInstance.option("disabled", false);

                let diffX = e.clientX - startX;
                if (isHorizontalLock && diffX > 100) {
                    foreground.style.transform = 'translateX(100%)';
                    setTimeout(() => postponeTask(task.id), 200);
                } else {
                    foreground.style.transform = 'translateX(0)';
                    swipeBg.style.opacity = '0';
                }
            });
        });
    }

    // Update global statistics
    function updateStats() {
        const statsTasks = showingAll ? tasks : tasks.filter(t => t.date === selectedDate);
        const total = statsTasks.length;
        const completed = statsTasks.filter(t => t.completed).length;
        
        completedCountEl.textContent = completed;
        totalCountEl.textContent = total;
        
        const progressPercent = total === 0 ? 0 : (completed / total) * 100;
        progressBar.style.width = `${progressPercent}%`;
        
        // Save to localStorage
        localStorage.setItem('holographicTasks', JSON.stringify(tasks));
    }

    // Add new task
    window.addTask = () => {
        const text = taskInput.value.trim();
        if (!text) {
            taskInput.focus();
            return;
        }

        const date = taskDate.value;
        const priority = currentPriority;

        const newTask = {
            id: Date.now(),
            text: text,
            date: date,
            priority: priority,
            completed: false,
            order: tasks.length
        };

        tasks.push(newTask);
        taskInput.value = '';
        renderTasks();
        updateStats();

        // Mobile UX: Close keyboard or scroll to item
        if (window.innerWidth < 600) {
            taskInput.blur();
        }
    };

    // Toggle task completion (Uses ID to be safer with sorting)
    window.toggleTask = (id, event) => {
        const index = tasks.findIndex(t => t.id === id);
        if (index !== -1) {
            tasks[index].completed = !tasks[index].completed;
            
            const li = event ? event.target.closest('.todo-item') : null;
            if (li) {
                // Physics bounce effect
                li.style.transform = 'scale(0.95)';
                setTimeout(() => {
                    li.style.transform = '';
                    renderTasks();
                    updateStats();
                }, 150);
            } else {
                renderTasks();
                updateStats();
            }
        }
    };

    // Edit task inline
    window.editTask = (id, event) => {
        event.stopPropagation();
        const task = tasks.find(t => t.id === id);
        if (!task || task.completed) return; // Do not edit if completed

        const textSpan = document.getElementById(`text-${id}`);
        if (!textSpan || textSpan.querySelector('input')) return;

        // Temporarily disable sortable to prevent dragging while editing
        if (todoList.sortableInstance) todoList.sortableInstance.option("disabled", true);

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'edit-input';
        input.value = task.text;

        const saveEdit = () => {
            const newText = input.value.trim();
            if (newText && newText !== task.text) {
                task.text = newText;
            }
            if (todoList.sortableInstance) todoList.sortableInstance.option("disabled", false);
            renderTasks();
            updateStats();
        };

        input.addEventListener('blur', saveEdit);
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                input.blur(); // Triggers saveEdit
            }
        });

        textSpan.innerHTML = '';
        textSpan.appendChild(input);
        input.focus();
        
        // Move cursor to end
        input.selectionStart = input.selectionEnd = input.value.length;
    };

    // Delete a task (Uses ID)
    window.deleteTask = (id, event) => {
        const li = event ? event.target.closest('.todo-item') : null;
        if (li) {
            li.classList.add('removing');
            setTimeout(() => {
                tasks = tasks.filter(t => t.id !== id);
                renderTasks();
                updateStats();
            }, 350); // wait for CSS transform to complete
        } else {
            tasks = tasks.filter(t => t.id !== id);
            renderTasks();
            updateStats();
        }
    };

    // Postpone Task Logic
    window.postponeTask = (id) => {
        const task = tasks.find(t => t.id === id);
        if (task) {
            let currentDate = new Date(task.date);
            currentDate.setDate(currentDate.getDate() + 1);
            task.date = currentDate.toISOString().split('T')[0];
            
            if (activeTaskId === id) {
                clearInterval(activeTimer);
                activeTimer = null;
                activeTaskId = null;
            }
            renderTasks();
            updateStats();
            if (window.navigator.vibrate) window.navigator.vibrate(50);
        }
    };

    // Pomodoro Timer Logic
    window.startFocus = (id) => {
        if (activeTimer) {
            clearInterval(activeTimer);
            activeTimer = null;
        }
        
        // Toggle off if clicking the already active timer
        if (activeTaskId === id) {
            activeTaskId = null;
            renderTasks();
            return;
        }

        activeTaskId = id;
        timeLeft = 25 * 60; // 25 minutes
        
        renderTasks(); // Apply focus-mode class and button text

        const tick = () => {
            const btn = document.getElementById(`focus-${activeTaskId}`);
            if (btn) btn.innerHTML = formatTime(timeLeft);
            
            if (timeLeft <= 0) {
                clearInterval(activeTimer);
                activeTimer = null;
                activeTaskId = null;
                renderTasks();
                setTimeout(() => alert('MISSION COMPLETED! FOCUS SESSION OVER.'), 100);
            }
        };

        activeTimer = setInterval(() => {
            timeLeft--;
            tick();
        }, 1000);
    };

    // Clear all tasks
    clearAllBtn.addEventListener('click', () => {
        if(confirm('您確定要清除所有待辦事項嗎？')) {
            tasks = [];
            renderTasks();
            updateStats();
        }
    });

    // View All button
    showAllBtn.addEventListener('click', () => {
        showingAll = true;
        showAllBtn.classList.remove('inactive-btn');
        showAllBtn.classList.add('active-btn');
        renderTasks();
        updateStats();
    });

    // Add task on Enter key
    taskInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            addTask();
        }
    });

    // Export completed tasks to Markdown
    exportBtn.addEventListener('click', () => {
        // Use the currently selected date, but if showingAll is true, maybe export everything?
        // User requested "今日完成的任務" (Today's completed tasks), so we export based on selectedDate.
        const focusDate = showingAll ? new Date().toISOString().split('T')[0] : selectedDate;
        const targetTasks = showingAll ? tasks : tasks.filter(t => t.date === focusDate);
        const completedTasks = targetTasks.filter(t => t.completed);

        if (completedTasks.length === 0) {
            alert('沒有已完成的任務可以匯出！ (No completed tasks to export)');
            return;
        }

        let mdContent = `# EXECUTION REPORT\n\n`;
        mdContent += `**Date:** ${focusDate}\n`;
        mdContent += `**Status:** ${completedTasks.length} missions accomplished.\n\n`;
        mdContent += `## ACCOMPLISHED MISSIONS:\n`;
        
        completedTasks.forEach(t => {
            mdContent += `- [x] **${t.text}** (Priority: ${t.priority})\n`;
        });
        
        mdContent += `\n---\n> *FOCUS • DISCIPLINE • CONSISTENCY • EXECUTE*\n`;

        const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Execution_Report_${focusDate}.md`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    });

    // Button click event
    addBtn.addEventListener('click', addTask);

    // Initial load
    init();
});
