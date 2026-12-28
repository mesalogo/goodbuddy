import type { TranslationShape } from '../../resource-types'
import type { workspace as chineseWorkspace } from '../zh-CN/workspace'

export const workspace = {
  workspaceMenu: {
    enter: 'Enter project', enterNamed: 'Enter project {{name}}',
    archived: 'Archived', back: 'Back', restore: 'Restore', restoreNamed: 'Restore project {{name}}', restoring: 'Restoring…',
    restored: '{{name}} restored to its project category.', restoreFailed: 'Could not restore the project.',
    loadingArchives: 'Loading archived projects…', loadArchivesFailed: 'Could not load archived projects.',
    retryArchives: 'Retry loading archives', noArchives: 'No archived projects. Archived projects can be restored here.',
    title: 'Projects and activity', close: 'Close projects and activity', search: 'Search projects',
    allProjects: 'All projects', allCategories: 'All', local: 'Local', remote: 'Remote', channels: 'Channels', categories: 'Project categories',
    showAllProjects: 'All projects', showAllProjectsHint: 'List every conversation in the sidebar, grouped by project',
    filter: 'Filter conversation status', conversations: 'Conversations', newConversation: 'New conversation',
    newIn: 'New conversation in {{name}}', noProjects: 'No matching projects. Try another search.',
    noConversations: 'No conversations in this scope match the filter.',
    filters: { all: 'All', attention: 'Attention', running: 'Running', completed: 'Completed' },
    groups: { attention: 'Needs attention', running: 'Running', recent: 'Recent conversations', completed: 'Completed' }
  },
  projectTree: {
    label: 'Conversations in all projects',
    projects: 'Projects',
    channels: 'Channels',
    empty: 'No conversations',
    showMore: 'Show more ({{count}})',
    showAll: 'Show all ({{count}})',
    showLess: 'Show less',
    conversationCount: '{{count}} conversations',
    host: 'SSH host {{host}}: {{state}}'
  },
  projectActivity: {
    title: 'All project activity',
    idle: 'No activity',
    empty: 'No conversation activity.',
    back: 'Back to projects',
    close: 'Close project activity',
    unassigned: 'No project',
    attentionCount: '{{count}} need attention',
    runningCount: '{{count}} running',
    completedCount: '{{count}} completed',
    groups: { attention: 'Needs attention', running: 'Running' },
    status: {
      running: 'Running',
      completed: 'Completed',
      approval: 'Waiting for approval',
      question: 'Waiting for your answer',
      attention: 'Needs attention'
    }
  },
  management: {
    importFiles: 'Import files', importing: 'Importing…', importTarget: 'Destination: {{path}}', imported: 'Imported {{count}} files into {{path}}.', created: 'Created',
    gitWorkspace: 'Git Workspace', more: 'More actions for {{name}}', browse: 'Browse directory', parent: 'Parent directory',
    createFile: 'New file', createDirectory: 'New directory', rename: 'Rename', move: 'Move', delete: 'Delete', properties: 'Properties',
    defaultOpen: 'Open with system application', name: 'Name', nameOnly: 'Name cannot contain path separators', destination: 'Destination directory',
    chooseDirectory: 'Choose directory', moveHelp: 'Choose a directory inside the current workspace. The file or folder keeps its name.',
    destinationOutside: 'Choose a directory inside the current workspace: {{root}}. Moving outside this workspace is not supported.',
    destinationUnavailable: 'The project directory is unavailable. Reopen the workspace and try again.',
    path: 'Path', type: 'Type', size: 'Size', modified: 'Modified', cancel: 'Cancel', deleteWarning: 'Permanently delete this entry and all directory contents. This cannot be undone.',
    branch: 'Branch', searchBranch: 'Search local or remote branches / new branch name', createBranch: 'Create and switch branch', fetch: 'Fetch', local: 'Local', remote: 'Remote',
    history: 'Commit history', resizeHistory: 'Resize commit history', noCommits: 'No commits on this branch', loadMore: 'Load more commits', backHistory: 'Back to history', backCommit: 'Back to commit files',
    changedView: 'Changed files view', list: 'List', tree: 'Tree'
  },
  builtInDefaultProject: {
    name: 'Default project',
    description: 'GoodBuddy default workspace'
  },
  projectSwitcher: {
    selector: {
      ariaLabel: 'Current project',
      userProjects: 'Local projects',
      remoteProjects: 'Remote projects',
      channelProjects: 'Remote channels',
      empty: 'No project selected',
      localDetail: 'Local folder · {{path}}',
      remotePath: '{{path}}',
      remoteHostGroup: 'SSH host: {{host}}',
      unavailableHost: 'Host unavailable',
      connectionStates: {
        disconnected: 'Disconnected',
        connecting: 'Connecting',
        ready: 'Ready',
        error: 'Error'
      },
      remoteDetail: '{{channel}} · Remote channel · {{path}}',
      remoteChannel: 'Remote channel',
      create: 'New project',
      settings: 'Project settings',
      settingsNamed: 'Manage project {{name}}'
    },
    recovery: {
      stages: {
        network: 'Restoring network connection…',
        agent: 'Restoring remote Agent…',
        runtime: 'Restoring remote Runtime…',
        cursor: 'Restoring conversation at event {{current}}',
        completed: 'Recovery completed'
      },
      failed: 'Recovery failed: {{message}}',
      retry: 'Retry recovery',
      retryNamed: 'Retry recovery for project {{name}}'
    },
    dialog: {
      createTitle: 'New project',
      settingsTitle: 'Project settings',
      closeCreate: 'Close new project',
      closeSettings: 'Close project settings',
      fields: {
        name: 'Name',
        description: 'Description',
        rootPath: 'Root folder',
        executionSpace: 'Execution space',
        defaultRuntime: 'Default Runtime for new conversations'
      },
      runtimeOptions: {
        direct: 'Direct model'
      },
      defaultRuntimeHelp:
        'Applies only to new conversations in this project. Existing conversations are unchanged.',
      channelManaged: 'GoodBuddy manages channel project names.',
      selectRoot: 'Select project root folder',
      rootRequired: 'Required: select a root folder to create the project.',
      danger: {
        title: 'Danger zone',
        description:
          'Deleting this project permanently removes its conversations, tasks, schedules, automatic supervision data, memories, and results from GoodBuddy. It does not delete the project folder or files on disk.',
        delete: 'Delete project',
        confirmation: 'Enter “{{projectName}}” to confirm deletion',
        cancel: 'Cancel deletion',
        deleting: 'Deleting',
        permanentlyDelete: 'Permanently delete project',
        keepOne: 'At least one available project must remain.'
      },
      archive: 'Archive project',
      archiving: 'Archiving',
      cancel: 'Cancel',
      create: 'Create',
      creating: 'Creating',
      save: 'Save project',
      saving: 'Saving'
    },
    errors: {
      save: 'Could not save the project',
      create: 'Could not create the project',
      selectRoot: 'Could not select the project root folder',
      archive: 'Could not archive the project',
      delete: 'Could not delete the project'
    },
    remote: {
      executionSpaces: {
        local: 'Local',
        ssh: 'Managed SSH'
      },
      executionSpaceFixed:
        'Existing projects cannot switch directly between local and managed SSH execution.',
      fields: {
        host: 'SSH host',
        root: 'Remote work directory'
      },
      loadingHosts: 'Loading saved hosts…',
      noHosts: 'No saved SSH hosts',
      hostHelp:
        'Host credentials remain centrally managed in Apps > Hosts and are not copied into the project.',
      readiness: {
        loading: 'Reading the Host validation record…',
        ready:
          'This Host is validated. Saving connects and checks the Agent, workspace, and Runtime.',
        unready:
          'This Host has not completed Host Key and connection validation. Validate it under Apps > Hosts first.',
        error:
          'Could not read this Host’s local validation record. Check it under Apps > Hosts.',
        saveBlocked:
          'The selected Host has not been validated. Validate its connection under Apps > Hosts first.',
        options: {
          loading: 'Reading',
          ready: 'Validated',
          unready: 'Validation required',
          error: 'Record unavailable'
        }
      },
      rootHelp:
        'Enter or choose a canonical absolute path beginning with /.',
      directoryPicker: {
        browse: 'Browse remote work directory',
        title: 'Select remote work directory',
        close: 'Close remote directory picker',
        currentPath: 'Current directory',
        parent: 'Go to parent directory',
        refresh: 'Refresh current directory',
        directory: 'Open directory {{name}}',
        loading: 'Loading remote directories…',
        empty: 'This directory has no subdirectories.',
        loadError: 'Could not load remote directories: {{message}}',
        unknownError: 'Check the SSH host connection and try again.',
        cancel: 'Cancel',
        select: 'Select this directory'
      },
      runtimeHelp:
        'Managed SSH projects can use direct models or an installed OpenCode or Continue Runtime. Direct-model file and command tools execute on the remote Host. Saving checks the Host, Agent, workspace, and selected Runtime.',
      actions: {
        save: 'Save remote project',
        saving: 'Saving remote project…'
      },
      progress: {
        progressLabel: 'Remote project save progress',
        stepsLabel: 'Remote project save stages'
      },
      phaseStatus: 'Current phase: {{phase}}',
      phases: {
        host: 'SSH host',
        agent: 'Remote Agent',
        workspace: 'Remote workspace',
        runtime: 'Remote Runtime',
        saving: 'Project settings'
      },
      validation: {
        host: 'Select a saved SSH host.',
        root:
          'The remote work directory must be an absolute path beginning with /.'
      },
      errors: {
        hostsUnavailable: 'The SSH host service is unavailable.',
        loadHosts: 'Could not load SSH hosts.',
        save: 'Could not save the remote project.'
      }
    }
  },
  sidebar: {
    ariaLabel: 'Assistant workspace',
    resizeAriaLabel: 'Resize assistant workspace',
    resizeValue: '{{width}} pixels',
    categoriesAriaLabel: 'Workspace categories',
    tabs: {
      notes: { label: 'Notes', description: 'Search notes, capture conversations, and append text.' },
      tasks: {
        label: 'Task center',
        description: 'Review task status and manage automations'
      },
      workspace: {
        label: 'Files',
        description: 'Browse project files, Git changes, and file contents'
      },
      browser: {
        label: 'Browser',
        description: 'View the live browser while the Agent works'
      },
      results: {
        label: 'Results',
        description: 'View generated or imported standalone results'
      },
      wecom: {
        label: 'WeCom',
        description: 'Search WeCom documents and use them in the conversation'
      },
      feishu: {
        label: 'Feishu',
        description: 'Browse Feishu wikis and drive and use them in the conversation'
      },
      terminal: {
        label: 'Terminal',
        description: 'Open a user terminal for the current project'
      }
    },
    workbar: {
      ariaLabel: 'Workbar applications',
      tablist: 'Open workbar applications',
      add: 'Open workbar application',
      scrollLeft: 'Scroll tabs left',
      scrollRight: 'Scroll tabs right',
      close: 'Close {{title}}',
      catalogTitle: 'New workbar application',
      catalogDescription: 'Choose an application to open in the workbar.',
      cancel: 'Cancel',
      targetError:
        'Could not resolve the current project terminal target. Try again.',
      catalog: 'Workbar application catalog',
      platformUnavailable: 'The application is off or not ready. Close this tab, or fix it in the application settings.',
      platformResolve: 'Open application settings',
      platformOff: 'Not connected or turned off',
      existing: 'Already open. Selecting switches to the existing instance.',
      multiple: 'Multiple instances supported',
      single: 'Single-instance application',
      resolve: 'Resolve',
      emptyTitle: 'No workbar applications are open',
      emptyDescription: 'Open an application to switch to it here.',
      open: 'Open application'
    },
    terminal: {
      loading: 'Loading terminal…',
      retry: 'Retry',
      ariaLabel: 'User terminal: {{title}}',
      location: {
        local: 'Local',
        target: 'Target'
      },
      states: {
        starting: 'Connecting',
        running: 'Connected',
        exited: 'Shell exited',
        interrupted: 'Connection interrupted',
        closing: 'Closing',
        failed: 'Connection failed',
        creating: 'Creating'
      },
      toolbar: {
        ariaLabel: 'Terminal actions',
        search: 'Search terminal',
        copy: 'Copy selection',
        paste: 'Paste',
        selectAll: 'Select all',
        selectAllAriaLabel: 'Select all terminal content',
        clear: 'Clear terminal',
        rename: 'Rename terminal'
      },
      reopen: {
        interrupted: 'Reconnect with a new shell',
        default: 'Reopen'
      },
      search: {
        label: 'Search terminal content',
        next: 'Find next'
      },
      rename: {
        label: 'Terminal name',
        save: 'Save name',
        cancel: 'Cancel'
      },
      status: {
        emulatorAriaLabel: 'Terminal input and output',
        ariaLabel: 'Terminal status',
        readingDirectory: 'Reading directory',
        readingShell: 'Reading shell',
        exitCode: '(exit code {{code}})'
      },
      errors: {
        ack: 'Could not acknowledge terminal output. Try again.',
        write: 'Could not write input to the terminal.',
        snapshot: 'Could not read the terminal session. Reopen it.',
        create: 'Could not create the terminal. Try again.',
        resize: 'Could not synchronize the terminal size.',
        copy: 'Could not copy the terminal selection.',
        paste: 'Could not paste into the terminal.',
        closePrevious: 'Could not close the previous terminal. Try again.'
      },
      closeDialog: {
        ariaLabel: 'Close terminal',
        title: 'Close terminal?',
        description:
          'Closing this tab ends the shell and its child processes.',
        cancel: 'Cancel',
        closing: 'Closing…',
        confirm: 'Close terminal',
        error: 'Could not close the terminal. Try again.'
      }
    },
    tasks: {
      approvalsTitle: 'Awaiting approval',
      noApprovals: 'There are no operations awaiting approval.',
      taskIndexTitle: 'Project tasks',
      runningCount: '{{count}} running',
      stats: {
        label: 'Current conversation statistics',
        currentConversation: 'Current conversation',
        noConversation: 'No conversation selected',
        replyDuration: 'Cumulative Agent reply time',
        messages: 'Messages',
        unavailable: 'Not available',
        incomplete: 'Some replies have no timing records. Only known durations are included.',
        partial: 'Partial records',
        timeHelp: 'About timing',
        timeDescription: 'Adds time while each Agent reply is running, excluding pauses, approval waits and idle time between replies. Old history and interrupted intervals are not reconstructed. Remote requests include only running time observed by the desktop.',
        taskDuration: 'Cumulative task time'
      },
      empty: 'Explicitly created tasks will appear here.',
      noFilterResults: 'No tasks match this filter.',
      loadOlder: 'Load older tasks',
      loadingOlder: 'Loading older tasks…',
      conversationUnavailable: 'Conversation unavailable',
      projectScope: 'Project: {{project}}',
      unboundProject: 'Unbound project',
      startedAt: 'Started {{time}}',
      nextRunAt: 'Next run: {{time}}',
      notStarted: 'Not run yet',
      scope: {
        ariaLabel: 'Task scope',
        currentProject: 'Current project',
        allProjects: 'All projects',
        noCurrentProject:
          'No project is active. Open a project to view and create tasks.'
      },
      filters: {
        all: 'All',
        summary: 'Filter: {{filter}} · {{count}} tasks',
        clear: 'Clear filter',
        ariaLabel: 'Filter tasks',
        active: 'Active',
        paused: 'Paused',
        finished: 'Finished'
      },
      schedule: {
        recurrence: {
          once: 'Once',
          daily: 'Daily',
          weekly: 'Weekly'
        },
        runNow: 'Run now',
        delete: 'Delete schedule',
        cancelDelete: 'Cancel deleting the schedule',
        confirmDelete: 'Confirm deleting the schedule for “{{title}}”',
        confirmDeleteAction: 'Stop future runs',
        deleteMessage:
          'This stops future automatic runs but keeps the task, conversation, and existing results.'
      }
    },
    workspace: {
      copyPath: 'Copy relative path',
      openFile: 'Open with system app',
      refreshing: 'Refreshing…',
      preview: 'Preview',
      source: 'Source',
      copyError: 'Unable to copy path.',
      back: 'Back to workspace',
      title: 'Files',
      projectTitle: 'Project workspace',
      fileSize: '{{formattedSize}} bytes',
      fileFallback: 'Project workspace file',
      reading: 'Reading file…',
      partialPreview: 'Loaded {{loaded}} / {{total}} bytes',
      loadMore: 'Load more',
      loadingMore: 'Loading…',
      refreshAriaLabel: 'Refresh workspace files',
      refresh: 'Refresh',
      gitUnavailable: 'Git status unavailable: {{error}}',
      fullDiff: 'View complete Git diff',
      truncatedDiff: '\n\n[Output exceeded the safety limit and was truncated]'
    },
    results: {
      title: 'Results',
      sectionTitle: 'Generated and imported results',
      loadingImage: 'Loading image…',
      retryImage: 'Retry loading image',
      import: 'Import files',
      importProjectHelp: 'Add local files to this project’s results, not a knowledge base.',
      importGlobalHelp: 'Add local files to global results, not a knowledge base.',
      importTooltip: 'Supports PDF, images, text, JSON, and local HTML files. PDFs display extracted text.',
      empty:
        'Generated files, images, reports, and manually imported content will appear here.'
    },
    browser: {
      title: 'Live browser',
      unbound: 'No conversation',
      interact: 'Interact',
      interacting: 'Interacting',
      close: 'Close browser',
      viewport: 'Browser page',
      empty:
        'Enter an address to open a page. The same live view appears here when the Agent uses the browser.',
      toolbar: {
        ariaLabel: 'Browser toolbar',
        back: 'Back',
        refresh: 'Refresh',
        stopLoading: 'Stop loading',
        address: 'Browser address',
        addressPlaceholder: 'Enter a web address',
        go: 'Go',
        fullscreen: 'Show browser fullscreen',
        exitFullscreen: 'Exit browser fullscreen'
      },
      statuses: {
        creating: 'Starting browser…',
        loading: 'Loading page…',
        acting: 'Agent is working on the page…',
        interactive: 'You are assisting on the page…',
        ready: 'Browser ready',
        failed: 'Browser operation failed',
        stopped: 'Browser stopped'
      }
    },
    errors: {
      workspacePreview: 'Could not preview the workspace file',
      runSchedule: 'Could not run the scheduled task',
      deleteSchedule: 'Could not delete the scheduled task',
      updateSchedule: 'Could not update the scheduled task',
      refreshWorkspace: 'Could not refresh workspace files',
      importResult: 'Could not import results',
      loadResult: 'Could not load the result',
      navigateBrowser: 'Could not open the web page',
      backBrowser: 'Could not go back',
      reloadBrowser: 'Could not refresh the web page',
      stopLoadingBrowser: 'Could not stop loading the page',
      closeBrowser: 'Could not close this browser tab',
      browserControlUnavailable: 'Browser tab controls are unavailable',
      interactBrowser: 'Could not open the browser interaction window',
      stopBrowser: 'Could not close the browser'
    }
  },
  task: {
    status: {
      queued: 'Idle',
      idle: 'Idle',
      running: 'Running',
      waiting_approval: 'Awaiting approval',
      paused: 'Paused',
      completed: 'Completed',
      failed: 'Failed',
      cancelled: 'Cancelled',
      interrupted: 'Interrupted'
    },
    fields: {
      schedule: 'Schedule',
      nextRun: 'Next run',
      outcome: 'Latest result'
    },
    schedule: {
      none: 'No schedule'
    },
    actions: {
      pause: 'Pause',
      resume: 'Resume'
    },
    notAvailable: 'Unavailable',
    completedAt: 'Completed {{time}}',
    noOutcome: 'No run result yet'
  },
  taskStrip: {
    ariaLabel: 'Tasks in this conversation',
    title: 'Conversation tasks',
    count: '{{count}}',
    create: 'New task',
    taskList: 'Task list'
  },
  files: {
    view: 'Workspace view',
    filesView: 'Files',
    changesView: 'Uncommitted changes ({{count}})',
    backToChanges: 'Back to uncommitted changes',
    viewCurrentFile: 'View current file',
    noChanges: 'No uncommitted changes. Edit project files to review their differences here.',
    notRepository: 'This directory is not a Git repository. You can still browse project files in the Files view.',
    staged: 'Staged changes',
    unstaged: 'Working tree changes',
    noDiff: 'No textual differences (the file may be empty or only its status changed).',
    diffTruncated: 'Diff output truncated.',
    retry: 'Retry',
    statuses: {
      added: 'Added',
      deleted: 'Deleted',
      renamed: 'Renamed',
      modified: 'Modified'
    },
    errors: {
      read: 'Could not read workspace files',
      openFolder: 'Could not open the folder',
      openFile: 'Could not open the file'
    },
    openFolderAriaLabel: 'Open folder {{name}} in the system file manager',
    openFolder: 'Open folder',
    openFileAriaLabel: 'Open file {{name}} with the system app',
    openFile: 'Open file',
    reading: 'Reading…',
    directoryTruncated:
      'This folder has more than 500 items. Only the first 500 are shown.',
    selectProject: 'Select a project to browse its workspace.',
    changedTitle: 'Uncommitted changes',
    loadMoreChanges: 'Load more changes ({{count}} remaining)',
    currentWorkspace: 'Current workspace',
    readingWorkspace: 'Reading workspace…',
    rootTruncated:
      'The root folder has more than 500 items. Only the first 500 are shown.',
    empty: 'The workspace is empty.'
  },
  office: {
    panelLabel: 'Online document', loading: 'Loading the document panel…', editOnline: 'Edit online (ShareServer)', editInDocumentTab: 'Edit in document tab',
    opening: 'Opening document', openingNamed: 'Opening {{name}}',
    emptyHint: 'Choose an Office file to edit with the configured ShareServer.',
    shortcutHint: 'Ctrl/Cmd+S saves back to the file. Ctrl/Cmd+Shift+S saves as a new file. Legacy format conversion and the first save of an attachment choose a new file.',
    pick: 'Choose an Office file to edit', retryOpen: 'Retry opening',
    closeTitle: 'Close document', saveFailedTitle: 'Failed to save to the source file',
    saveAndClose: 'Save to source file and close', retrySave: 'Retry saving', saveAsAndClose: 'Save as and close', saveAs: 'Save as',
    discardAndClose: 'Close without saving to the source file', continueEditing: 'Continue editing',
    updateRequired: 'Update GoodBuddy and try again', switchedTab: 'Switched to the existing editing tab for this file.',
    saving: 'Waiting for the server to save and write the file…', saved: 'Version {{revision}} saved to the file', saveAsCancelled: 'Save as cancelled',
    sent: 'Sent to the current conversation. Fetch the revision after the reply completes. The original selection is verified before applying.',
    reviewReply: 'Review the revision before applying it to the original selection.',
    stillWaiting: 'The conversation is still waiting for or generating a reply. Check progress or cancel it in the conversation.',
    applied: 'The original selection was replaced. You can undo. Press Ctrl/Cmd+S to save back to the file.',
    serverRequired: 'Save a ShareServer URL with Office support under Device sharing first.',
    updateRequiredForSharing: 'Update GoodBuddy before configuring the ShareServer connection'
  },
  question: {
    task: 'Task: {{title}}',
    pendingCount: '{{count}} pending questions. Answer them in order.',
    locate: 'Go to question form',
    title: 'OpenCode needs more information',
    otherAnswer: 'Other answer',
    answerPlaceholder: 'Enter your answer',
    skip: 'Skip',
    submitting: 'Submitting…',
    submit: 'Submit answers',
    error: 'Could not submit answers. Try again.',
    confirmYes: 'Yes',
    confirmNo: 'No'
  },
  primitives: {
    scope: {
      global: 'Global',
      project: 'Project: {{projectName}}',
      unavailable: 'Scope unavailable'
    },
    destructive: {
      defaultMessage: 'Confirm {{triggerLabel}}.',
      cancel: 'Cancel'
    }
  }
} satisfies TranslationShape<typeof chineseWorkspace>
