local utils = require("utils")

local commands = {}

commands["git_root"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    utils.printf("%s", utils.clean_path(root))
end

clink.argmatcher("git_root"):addarg(clink.dirmatches)

-- clone a given repo
commands["clone"] = function(args)
    if not args or not args:match("^%S+$") then
        utils.errorf("usage: clone [owner/]repo")

        return
    end

    local repo = args:gsub("%.git$", "")

    if not repo:find("/", 1, true) then
        repo = string.format("coalaura/%s", repo)
    end

    local name = repo:match("^[%w_%-]+/([%w_.%-]+)$")

    if not name or name == "." or name == ".." then
        utils.errorf("invalid repository %s", args)

        return
    end

    local ssh = string.format("git@github.com:%s.git", repo)

    utils.printf("cloning %s", repo)

    return string.format("git.exe clone %s", utils.escape_input(ssh))
end

-- pull a given repo
commands["pull"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    utils.printf("pulling %s", utils.clean_path(root))

    return string.format("git.exe -C %s pull --rebase", utils.escape_path(root))
end

clink.argmatcher("pull"):addarg(clink.dirmatches)

-- add, commit and push a given repo
commands["push"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local escaped_root = utils.escape_path(root)

    utils.printf("checking %s", utils.clean_path(root))

    os.execute(string.format("git.exe -C %s add -A", escaped_root))

    if os.execute(string.format("git.exe -C %s diff-index --quiet HEAD -- 2>nul", escaped_root)) then
        utils.errorf("nothing to commit")

        return
    end

    os.execute(string.format("git.exe -C %s status -sb", escaped_root))

    local msg = utils.read_line("message: ", "update")

    utils.printf("pushing %s", utils.clean_path(root))

    os.execute(string.format("git.exe -C %s commit -m \"%s\"", escaped_root, utils.escape_input(msg)))
    os.execute(string.format("git.exe -C %s push", escaped_root))
end

clink.argmatcher("push"):addarg(clink.dirmatches)

-- create and push a git tag
commands["tag"] = function(args)
    local force = false
    local target_dir

    for _, argument in ipairs(utils.split_args(args)) do
        if argument == "--force" then
            force = true
        elseif not target_dir then
            target_dir = argument
        else
            utils.errorf("usage: tag [--force] [directory]")

            return
        end
    end

    target_dir = target_dir or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local escaped_root = utils.escape_path(root)
    local lines = utils.git_tag_lines(root, 1)

    if lines and #lines > 0 then
        local last_tag, last_msg = utils.parse_git_tag_line(lines[1])

        utils.printf("current: %s", last_tag)
        utils.subf("%s", last_msg)

        local commit_check = io.popen(string.format(
            "git.exe -C %s log -1 --format=%%h \"%s..HEAD\" 2>nul",
            escaped_root,
            utils.escape_input(last_tag)
        ))

        local has_commits = commit_check and commit_check:read("*l")

        if commit_check then
            commit_check:close()
        end

        if not force and (not has_commits or has_commits == "") then
            utils.errorf("no new commits since %s", last_tag)

            return
        end

        utils.printf("commits:")

        local handle = io.popen(string.format(
            "git.exe -C %s log --format=\"%%h %%s\" \"%s..HEAD\" 2>nul",
            escaped_root,
            utils.escape_input(last_tag)
        ))

        if handle then
            for line in handle:lines() do
                utils.subf("%s", line)
            end

            handle:close()
        end
    else
        utils.printf("current: n/a")

        local commit_check = io.popen(string.format(
            "git.exe -C %s log -1 --format=%%h HEAD 2>nul",
            escaped_root
        ))

        local has_commits = commit_check and commit_check:read("*l")

        if commit_check then
            commit_check:close()
        end

        if not has_commits or has_commits == "" then
            utils.errorf("no commits to tag")

            return
        end

        utils.printf("commits:")

        local handle = io.popen(string.format(
            "git.exe -C %s log --format=\"%%h %%s\" HEAD 2>nul",
            escaped_root
        ))

        if handle then
            for line in handle:lines() do
                utils.subf("%s", line)
            end

            handle:close()
        end
    end

    utils.printf("")

    local tag_name = utils.read_line("new tag: ", "")

    tag_name = utils.trim(tag_name)

    if tag_name == "" then
        utils.errorf("tag name is required")

        return
    end

    if not utils.is_valid_tag_name(tag_name) then
        utils.errorf("invalid tag name: use prefix1.2.3[-suffix]")

        return
    end

    local msg = utils.read_line("message: ", "")

    msg = utils.trim(msg)

    if msg == "" then
        utils.errorf("message is required")

        return
    end

    local escaped_msg = utils.escape_input(msg)

    utils.printf("tagging %s as %s", utils.clean_path(root), tag_name)

    local cmd = string.format(
        "git.exe -C %s tag -a %s -m \"%s\"",
        escaped_root,
        tag_name,
        escaped_msg
    )

    if not os.execute(cmd) then
        utils.errorf("failed to create tag")

        return
    end

    utils.printf("pushing tag %s", tag_name)

    cmd = string.format("git.exe -C %s push origin %s", escaped_root, tag_name)

    if not os.execute(cmd) then
        utils.errorf("failed to push tag")

        return
    end

    utils.successf("tagged and pushed %s", tag_name)
end

clink.argmatcher("tag"):addarg(clink.dirmatches):addflags("--force")

-- delete and push-delete a git tag
commands["dtag"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local lines = utils.git_tag_lines(root, 1)

    if not lines or #lines == 0 then
        utils.errorf("no tags found")

        return
    end

    local current_tag, current_msg = utils.parse_git_tag_line(lines[1])

    utils.printf("current: %s", current_tag)
    utils.subf("%s", current_msg)
    utils.printf("")

    local delete_name = utils.read_line("delete tag: ", "")

    delete_name = utils.trim(delete_name)

    if delete_name == "" then
        utils.errorf("tag name is required")

        return
    end

    local escaped_root = utils.escape_path(root)

    utils.printf("deleting %s from %s", delete_name, utils.clean_path(root))

    local cmd = string.format(
        "git.exe -C %s push origin :refs/tags/%s",
        escaped_root,
        delete_name
    )

    if not os.execute(cmd) then
        utils.errorf("failed to delete remote tag")

        return
    end

    cmd = string.format("git.exe -C %s tag -d %s", escaped_root, delete_name)

    if not os.execute(cmd) then
        utils.errorf("failed to delete local tag")

        return
    end

    utils.successf("deleted and pushed %s", delete_name)
end

clink.argmatcher("dtag"):addarg(clink.dirmatches)

-- delete, recreate, and push a git tag
commands["rtag"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local lines = utils.git_tag_lines(root, 1)

    if not lines or #lines == 0 then
        utils.errorf("no tags found")

        return
    end

    local current_tag, current_msg = utils.parse_git_tag_line(lines[1])

    utils.printf("current: %s", current_tag)
    utils.subf("%s", current_msg)
    utils.printf("")

    local tag_name = utils.read_line("re-tag: ", "")

    tag_name = utils.trim(tag_name)

    if tag_name == "" then
        utils.errorf("tag name is required")

        return
    end

    local escaped_root = utils.escape_path(root)

    -- get existing tag message
    local handle = io.popen(string.format("git.exe -C %s tag -l --format=\"%%(contents:subject)\" \"%s\" 2>nul", escaped_root, utils.escape_input(tag_name)))
    local msg = ""

    if handle then
        msg = utils.trim(handle:read("*a") or "")

        handle:close()
    end

    if msg == "" then
        msg = "update " .. tag_name
    end

    local escaped_msg = utils.escape_input(msg)

    utils.printf("deleting %s from %s", tag_name, utils.clean_path(root))

    local cmd = string.format(
        "git.exe -C %s push origin :refs/tags/%s",
        escaped_root,
        tag_name
    )

    if not os.execute(cmd) then
        utils.errorf("failed to delete remote tag")

        return
    end

    cmd = string.format("git.exe -C %s tag -d %s", escaped_root, tag_name)

    if not os.execute(cmd) then
        utils.errorf("failed to delete local tag")

        return
    end

    utils.printf("tagging %s as %s", utils.clean_path(root), tag_name)

    cmd = string.format(
        "git.exe -C %s tag -a %s -m \"%s\"",
        escaped_root,
        tag_name,
        escaped_msg
    )

    if not os.execute(cmd) then
        utils.errorf("failed to create tag")

        return
    end

    utils.printf("pushing tag %s", tag_name)

    cmd = string.format("git.exe -C %s push origin %s", escaped_root, tag_name)

    if not os.execute(cmd) then
        utils.errorf("failed to push tag")

        return
    end

    utils.successf("re-tagged and pushed %s", tag_name)
end

clink.argmatcher("rtag"):addarg(clink.dirmatches)

-- list recent tags with first message lines
commands["tags"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local lines, list_err = utils.git_tag_lines(root, 5)

    if not lines then
        utils.errorf(list_err or "failed to list tags")

        return
    end

    if #lines == 0 then
        utils.errorf("no tags found")

        return
    end

    for _, line in ipairs(lines) do
        local tag_name, tag_msg = utils.parse_git_tag_line(line)

        utils.printf("%s", tag_name)
        utils.subf("%s", tag_msg)
        utils.printf("")
    end
end

clink.argmatcher("tags"):addarg(clink.dirmatches)

-- print git remote origin
commands["origin"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local url = utils.git_remote(root)

    if not url then
        utils.errorf("failed to get remote")

        return
    end

    utils.printf("origin: %s", url)
end

clink.argmatcher("origin"):addarg(clink.dirmatches)

-- reset and cleans git repo
commands["trash"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local msg = utils.read_line("trash everything? [y/N] ", "n")

    if msg ~= "y" and msg ~= "Y" then
        utils.errorf("aborted")

        return
    end

    local escaped_root = utils.escape_path(root)

    utils.printf("aborting pending operations...")

    os.execute(string.format("git.exe -C %s rebase --abort 2>nul", escaped_root))
    os.execute(string.format("git.exe -C %s merge --abort 2>nul", escaped_root))
    os.execute(string.format("git.exe -C %s cherry-pick --abort 2>nul", escaped_root))
    os.execute(string.format("git.exe -C %s bisect reset 2>nul", escaped_root))

    utils.printf("resetting...")

    if not os.execute(string.format("git.exe -C %s reset --hard", escaped_root)) then
        utils.errorf("failed to reset")

        return
    end

    utils.printf("cleaning...")

    if not os.execute(string.format("git.exe -C %s clean -fd", escaped_root)) then
        utils.errorf("failed to clean")

        return
    end

    utils.successf("cleaned")
end

clink.argmatcher("trash"):addarg(clink.dirmatches)

-- convert https to ssh git repo
commands["git_ssh"] = function(args)
    local target_dir = args or os.getcwd()

    local root = utils.git_root(target_dir)

    local ok, err = utils.is_git(root)

    if not ok then
        utils.errorf(err)

        return
    end

    local url = utils.git_remote(root)

    if not url then
        utils.errorf("failed to get remote")

        return
    end

    if not url:match("%.git$") then
        url = url .. ".git"
    end

    local ssh = url:gsub("^https://github%.com/([^/]+)/(.+)%.git", "git@github.com:%1/%2.git")

    if ssh == url then
        utils.errorf("already an ssh remote")

        return
    end

    os.execute(string.format("git.exe -C %s remote set-url origin \"%s\"", utils.escape_path(root), ssh))

    utils.successf("set remote to %s", ssh)
end

clink.argmatcher("git_ssh"):addarg(clink.dirmatches)

-- profile a project
commands["profile"] = function(args)
    local target_dir = os.getcwd()

    local focus = ""

    if args and args ~= "" then
        local first_word = args:match("^(%S+)")

        if first_word and first_word:sub(1, 1) ~= "-" then
            focus = first_word

            args = args:sub(#first_word + 1)
        end
    end

    local extra_args = utils.format_extra_args(args)

    if utils.is_go(target_dir) then
        if not utils.go_generate(target_dir) then
            return
        end

        local go_env = utils.prepare_go_env("windows", "amd64", extra_args)

        os.execute("rmdir /s /q .profile 2>nul")
        os.execute("mkdir .profile 2>nul")

        if focus ~= "" then
            utils.printf("[go] profiling %s (focus: %s)", utils.clean_path(target_dir), focus)

            os.execute(utils.command_with_env(string.format("go build -gcflags=\"-m -m\" ./... 2>&1 | findstr /I \"%s\" > .profile\\escape_analysis.txt", focus), go_env.env))
            os.execute(utils.command_with_env(string.format("go build -gcflags=\"-d=ssa/check_bce/debug=1\" ./... 2>&1 | findstr /I \"%s\" > .profile\\bce.txt", focus), go_env.env))
        else
            utils.printf("[go] profiling %s", utils.clean_path(target_dir))

            os.execute(utils.command_with_env("go build -gcflags=\"-m\" ./... > .profile\\escape_analysis.txt 2>&1", go_env.env))
            os.execute(utils.command_with_env("go build -gcflags=\"-d=ssa/check_bce/debug=1\" ./... > .profile\\bce.txt 2>&1", go_env.env))
        end

        os.execute(utils.command_with_env(
            string.format("go test -run=^$ -bench=. -benchmem -cpuprofile=.profile\\cpu.prof -memprofile=.profile\\mem.prof -mutexprofile=.profile\\mutex.prof -blockprofile=.profile\\block.prof -goroutineleakprofile=.profile\\goroutineleak.prof -trace=.profile\\trace.out %s %s ./... > .profile\\bench.txt 2>&1", go_env.tags_str, go_env.extra_args),
            go_env.env
        ))

        utils.successf("profile complete")
        utils.subf("escape/inline:   .profile\\escape_analysis.txt")
        utils.subf("bce misses:      .profile\\bce.txt")
        utils.subf("benchmarks:      .profile\\bench.txt")
        utils.subf("cpu profile:     go tool pprof -http=:8080 .profile\\cpu.prof")
        utils.subf("mem profile:     go tool pprof -http=:8081 .profile\\mem.prof")
        utils.subf("mutex blocks:    go tool pprof -http=:8082 .profile\\mutex.prof")
        utils.subf("goroutine leaks: go tool pprof -http=:8083 .profile\\goroutineleak.prof")
        utils.subf("trace ui:        go tool trace .profile\\trace.out")

        return
    end

    utils.errorf("%s is not a recognized profile project", utils.clean_path(target_dir))
end

-- auto-fix/lint a project
commands["fix"] = function(args)
    local target_dir = os.getcwd()

    local parsed = utils.parse_args("fix", {"go", "js"}, false, false, args)

    if not parsed then
        return ""
    end

    local target_lang = parsed.lang
    local pass_args = utils.format_extra_args(parsed.pass)

    if not target_lang or target_lang == "" then
        target_lang = utils.detect_lang("fix", target_dir)
    end

    if target_lang == "go" then
        utils.printf("[go] fixing %s", utils.clean_path(target_dir))

        return string.format("go fix %s ./... && go fmt %s ./...", pass_args, pass_args)
    elseif target_lang == "js" then
        utils.printf("[biome] fixing %s", utils.clean_path(target_dir))

        local config = path.join(utils.home(), "biome.json")

        return string.format("biome check --write --reporter=summary --no-errors-on-unmatched --log-level=info --config-path=%s %s", utils.escape_path(config), pass_args)
    end

    utils.errorf("unknown or undetected project type to fix")

    return ""
end

clink.argmatcher("fix"):addarg({"go", "js", "ts", "node"})

-- update a go project
commands["goup"] = function(args)
    local target_dir = args or os.getcwd()

    if not utils.is_go(target_dir) then
        utils.errorf("%s is not a go project.", utils.clean_path(target_dir))

        return
    end

    local escaped_dir = utils.escape_path(target_dir)

    if not utils.command_ok(os.execute(string.format("go -C %s get -u ./...", escaped_dir))) then
        utils.errorf("failed to update packages")

        return
    end

    if not utils.command_ok(os.execute(string.format("go -C %s mod tidy", escaped_dir))) then
        utils.errorf("failed to tidy module")

        return
    end

    utils.successf("updated packages")
end

clink.argmatcher("goup"):addarg(clink.dirmatches)

-- set the lowest Go version supported by a project
commands["gover"] = function(args)
    local target_dir = args or os.getcwd()

    if not utils.is_go(target_dir) then
        utils.errorf("%s is not a go project", utils.clean_path(target_dir))

        return
    end

    local mod_path = path.join(target_dir, "go.mod")
    local sum_path = path.join(target_dir, "go.sum")
    local original_mod = utils.read_file(mod_path)
    local original_sum = utils.read_file(sum_path)
    local escaped_dir = utils.escape_path(target_dir)
    local env = { GOTOOLCHAIN = "local", GOWORK = "off" }

    local function restore_module()
        utils.write_file(mod_path, original_mod)

        if original_sum then
            utils.write_file(sum_path, original_sum)
        else
            os.remove(sum_path)
        end
    end

    local handle = io.popen(utils.command_with_env("go env GOVERSION 2>nul", env))

    if not handle then
        utils.errorf("failed to detect Go version")

        return
    end

    local host_version = utils.trim(handle:read("*l") or ""):match("^go([%d%.]+)$")

    handle:close()

    if not host_version then
        utils.errorf("failed to detect Go version")

        return
    end

    local host_minor = tonumber(host_version:match("^1%.(%d+)"))

    local seen_versions = {}

    local legacy_toolchains = {
        [11] = "go1.11.13",
        [12] = "go1.12.17",
        [13] = "go1.13.15",
        [14] = "go1.14.15",
        [15] = "go1.15.15",
        [16] = "go1.16.15",
        [17] = "go1.17.13",
        [18] = "go1.18.10",
        [19] = "go1.19.13",
        [20] = "go1.20.14",
    }

    for minor = 11, host_minor do
        seen_versions[string.format("1.%d", minor)] = true
    end

    handle = io.popen(utils.command_with_env(
        string.format("go -C %s list -m -f \"{{.GoVersion}}\" all 2>nul", escaped_dir),
        env
    ))

    if handle then
        for line in handle:lines() do
            local version = utils.trim(line):gsub("^go", "")

            if version:match("^1%.%d+%.?%d*$") then
                seen_versions[version] = true
            end
        end

        handle:close()
    end

    local versions = {}

    for version in pairs(seen_versions) do
        table.insert(versions, version)
    end

    table.sort(versions, function(left, right)
        local left_minor, left_patch = left:match("^1%.(%d+)%.?(%d*)$")
        local right_minor, right_patch = right:match("^1%.(%d+)%.?(%d*)$")

        left_minor = tonumber(left_minor)
        left_patch = tonumber(left_patch) or 0
        right_minor = tonumber(right_minor)
        right_patch = tonumber(right_patch) or 0

        return left_minor < right_minor or (left_minor == right_minor and left_patch < right_patch)
    end)

    utils.printf("finding minimum Go version for %s", utils.clean_path(target_dir))

    for _, version in ipairs(versions) do
        utils.printf("testing %s", version)

        restore_module()

        local edit = utils.command_with_env(
            string.format("go -C %s mod edit -go=%s >nul 2>&1", escaped_dir, version),
            env
        )

        local tidy = utils.command_with_env(
            string.format("go -C %s mod tidy -go=%s >nul 2>&1", escaped_dir, version),
            env
        )

        local minor = tonumber(version:match("^1%.(%d+)"))
        local vet_env = env
        local vet_flags = "-stdversion "

        if minor < 21 then
            vet_env = { GOTOOLCHAIN = legacy_toolchains[minor], GOWORK = "off" }
            vet_flags = ""
        end

        local vet = utils.command_with_env(
            string.format("go -C %s vet %s./... >nul 2>&1", escaped_dir, vet_flags),
            vet_env
        )

        if utils.command_ok(os.execute(edit)) and
            utils.command_ok(os.execute(tidy)) and
            utils.command_ok(os.execute(vet))
        then
            utils.successf("set minimum Go version to %s", version)

            return
        end
    end

    restore_module()

    utils.errorf("could not determine a compatible Go version up to %s", host_version)
end

clink.argmatcher("gover"):addarg(clink.dirmatches)

-- initialize a new go project
commands["mkgo"] = function(args)
    local name = utils.trim(args)

    if not name:match("^[A-Za-z0-9_][A-Za-z0-9_%-]*$") then
        utils.errorf("missing or invalid project name")

        return
    end

    if utils.exists(name) then
        utils.errorf("%s already exists", name)

        return
    end

    utils.printf("creating %s", name)

    local created, mk_err = os.mkdir(name)

    if not created then
        utils.errorf("failed to mkdir %s: %s", name, mk_err)

        return
    end

    local changed, ch_error = os.chdir(name)

    if not changed then
        utils.errorf("failed to chdir %s: %s", name, ch_error)

        return
    end

    local mod_name = name

    local gh_user = utils.get_github_username()

    if gh_user then
        mod_name = string.format("github.com/%s/%s", gh_user, name)

        utils.printf("initializing %s", mod_name)
    else
        utils.printf("initializing %s (local)", mod_name)
    end

    local go_init = string.format("go mod init \"%s\" >nul 2>&1", mod_name)

    if not utils.command_ok(os.execute(go_init)) then
        utils.errorf("failed to initialize mod")

        os.chdir("..")

        return
    end

    utils.printf("preparing git")

    local git_init = {
        "git init >nul 2>&1",
        "git add go.mod >nul 2>&1",
        "git commit -m \"initial commit\" >nul 2>&1"
    }

    for _, cmd in ipairs(git_init) do
        if not utils.command_ok(os.execute(cmd)) then
            utils.errorf("failed to initialize git")

            os.chdir("..")

            return
        end
    end

    utils.successf("initialized %s", name)
end

-- show TCP listeners and UDP bound sockets by port or process name
commands["listen"] = function(args)
    local parsed = utils.split_args(args or "")

    if #parsed ~= 1 then
        utils.errorf("usage: listen <port|name>")

        return
    end

    local query = parsed[1]
    local port

    if query:match("^%d+$") then
        port = tonumber(query)

        if not port or port < 1 or port > 65535 then
            utils.errorf("invalid port '%s'", query)

            return
        end
    end

    local processes = {}

    local tasklist = io.popen("tasklist.exe /FO CSV /NH 2>nul")

    if not tasklist then
        utils.errorf("failed to list processes")

        return
    end

    for line in tasklist:lines() do
        local name, pid = line:match('^"([^"]+)","(%d+)"')

        if name then
            processes[tonumber(pid)] = name
        end
    end

    tasklist:close()

    local netstat = io.popen("netstat.exe -ano 2>nul")

    if not netstat then
        utils.errorf("failed to list sockets")

        return
    end

    local matches = {}

    for line in netstat:lines() do
        local protocol, address, _, state, pid = line:match("^%s*(TCP)%s+(%S+)%s+(%S+)%s+(%S+)%s+(%d+)%s*$")

        if protocol and state ~= "LISTENING" then
            protocol = nil
        end

        if not protocol then
            protocol, address, _, pid = line:match("^%s*(UDP)%s+(%S+)%s+(%S+)%s+(%d+)%s*$")
        end

        if protocol then
            local socket_port = tonumber(address:match(":(%d+)$"))
            local process_id = tonumber(pid)

            local name = processes[process_id] or "(unknown)"

            if socket_port and (port and socket_port == port or not port and name:lower():find(query:lower(), 1, true)) then
                table.insert(matches, {
                    protocol = protocol,
                    address = address,
                    port = socket_port,
                    pid = process_id,
                    name = name
                })
            end
        end
    end

    netstat:close()

    if #matches == 0 then
        if port then
            utils.errorf("no TCP/UDP listeners on port %d", port)
        else
            utils.errorf("no TCP/UDP listeners for '%s'", query)
        end

        return
    end

    table.sort(matches, function(left, right)
        if left.port ~= right.port then
            return left.port < right.port
        end

        if left.protocol ~= right.protocol then
            return left.protocol < right.protocol
        end

        if left.address ~= right.address then
            return left.address < right.address
        end

        return left.pid < right.pid
    end)

    if port then
        utils.printf("listening on :%d", port)
    else
        utils.printf("listeners matching '%s'", query)
    end

    for _, entry in ipairs(matches) do
        utils.subf("%-3s %-35s %6d  %s", entry.protocol, entry.address, entry.pid, entry.name)
    end
end

-- create an ssh tunnel for a specific port
commands["tunnel"] = function(args)
    if not args then
        utils.errorf("usage: tunnel <host> <port>")

        return
    end

    local host, port = args:match("^(%S+)%s+(%d+)$")

    if not host or not port then
        utils.errorf("usage: tunnel <host> <port>")

        return
    end

    utils.printf("starting tunnel :%s to %s:%s...", port, host, port)

    return string.format(
        "ssh -N -o ExitOnForwardFailure=yes -o PermitLocalCommand=yes -o LocalCommand=\"echo \x1b[32m::\x1b[0m tunnel opened on port %s\" -L %s:localhost:%s %s",
        port, port, port, utils.escape_input(host)
    )
end

-- search shell history (literal by default, -r for regex)
commands["hist"] = function(args)
    if not args or args == "" then
        utils.errorf("usage: hist [-r] <pattern>")

        return ""
    end

    local use_regex = false

    if args:match("^%-r%s") then
        use_regex = true

        args = args:sub(3)
    end

    local pattern = utils.trim(args)

    if pattern == "" then
        utils.errorf("usage: hist [-r] <pattern>")

        return ""
    end

    if use_regex then
        return string.format("history | grep.exe --color=auto -i -e \"%s\"", utils.escape_input(pattern))
    end

    return string.format("history | grep.exe --color=auto -i -F -e \"%s\"", utils.escape_input(pattern))
end

-- download and run vencord installer
commands["vencord"] = function()
    local tmp = os.getenv("TMP") or os.getenv("TEMP") or utils.home()

    local out = path.join(tmp, "VencordInstallerCli.exe")

    os.remove(out)

    utils.printf("downloading installer")

    local ok = os.execute(string.format(
        "curl -L -f --silent --show-error -o %s \"https://github.com/Vencord/Installer/releases/latest/download/VencordInstallerCli.exe\" 2>nul",
        utils.escape_path(out)
    ))

    if not ok then
        utils.errorf("failed to download installer")

        os.remove(out)

        return
    end

    utils.printf("running installer")

    os.execute(utils.escape_path(out))

    os.remove(out)
end

-- safer rm that confirms folder deletes
commands["rm"] = function(args)
    if not args or args == "" then
        return "coreutils rm"
    end

    local parsed = utils.split_args(args)
    local parsing_opts = true

    for _, argument in ipairs(parsed) do
        local continue = false

        if parsing_opts then
            if argument == "--" then
                parsing_opts = false

                continue = true
            elseif argument:sub(1, 1) == "-" then
                continue = true
            end
        end

        if not continue and os.isdir(argument) then
            local reply = utils.read_line(
                string.format("remove \x1b[36m%s\x1b[0m? [y/N] ", argument),
                "n"
            )

            if reply ~= "y" and reply ~= "Y" then
                utils.errorf("rm aborted")

                return ""
            end
        end
    end

    return string.format("coreutils rm %s", args)
end

clink.argmatcher("rm"):addarg(clink.filematches)

-- update env
commands["envup"] = function()
    local env_dir = path.join(utils.home(), "env")

    if not os.isdir(env_dir) then
        utils.errorf("env directory not found")

        return
    end

    utils.printf("updating env in %s", utils.clean_path(env_dir))

    return string.format("cd /d %s && setup.cmd", utils.escape_path(env_dir))
end

-- specialty windows only commands
require("pkill").register_command(commands)

-- Command handler
clink.onfilterinput(function(text)
    if not text then
        return
    end

    local command, arguments = text:match("^(%S+)%s*(.*)$")

    if command == "debug" then
        utils.setIsDebug(true)

        command, arguments = (arguments or ""):match("^(%S+)%s*(.*)$")
    else
        utils.setIsDebug(false)
    end

    if not command then
        return
    end

    arguments = utils.trim(arguments)

    if arguments == "" then
        arguments = nil
    end

    -- handle .command shorthand for local executables
    local name = command:match("^%.([%w_%-]+)$")

    if name then
        local cwd = os.getcwd()

        for _, ext in ipairs({".exe", ".cmd", ".bat"}) do
            local full_path = path.join(cwd, name .. ext)

            if os.isfile(full_path) then
                utils.printf("running .\\%s%s", name, ext)

                local extra = arguments and (" " .. arguments) or ""

                return "call " .. utils.escape_path(full_path) .. extra
            end
        end

        utils.errorf("no executable found for %s", name)

        return ""
    end

    local func = commands[command]

    if not func then
        return
    end

    local result = func(arguments)

    if result ~= "" and utils.isDebug() then
        utils.printf("$ %s", result or "n/a")

        return ""
    end

    return result or ""
end)
