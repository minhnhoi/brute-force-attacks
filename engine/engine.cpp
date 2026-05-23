#include <windows.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

using namespace std;

struct Config {
    string mode = "brute";
    string file;
    string charset = "0123456789";
    int minLen = 1;
    int maxLen = 4;
    int workers = 8;
    string wordlist;
    string sevenzip = "7z";
    string winrar = "";
    string unrar = "";
    string startValue = "";
};

static atomic<bool> g_found(false);
static atomic<bool> g_hardError(false);
static atomic<unsigned long long> g_tried(0);
static mutex g_printMutex;
static mutex g_currentMutex;
static string g_current = "";
static string g_foundPassword = "";

string lowerStr(string s) {
    transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return (char)tolower(c); });
    return s;
}

bool endsWith(const string &s, const string &suffix) {
    if (s.size() < suffix.size()) return false;
    return lowerStr(s.substr(s.size() - suffix.size())) == lowerStr(suffix);
}

string archiveType(const string &file) {
    string f = lowerStr(file);
    if (endsWith(f, ".rar")) return "rar";
    if (endsWith(f, ".7z")) return "7z";
    if (endsWith(f, ".zip") || endsWith(f, ".zip.001")) return "zip";
    return "other";
}

string nowElapsedString(chrono::steady_clock::time_point start) {
    auto now = chrono::steady_clock::now();
    double sec = chrono::duration<double>(now - start).count();
    ostringstream oss;
    oss.setf(ios::fixed);
    oss.precision(2);
    oss << sec;
    return oss.str();
}

string urlSafe(string s) {
    for (char &c : s) {
        if (c == ' ') c = '_';
    }
    return s;
}

wstring utf8ToWide(const string &s) {
    if (s.empty()) return L"";
    int sizeNeeded = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), NULL, 0);
    wstring result(sizeNeeded, 0);
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), result.data(), sizeNeeded);
    return result;
}

wstring quoteArg(const wstring &arg) {
    if (arg.empty()) return L"\"\"";

    bool needQuotes = false;
    for (wchar_t c : arg) {
        if (iswspace(c) || c == L'"') {
            needQuotes = true;
            break;
        }
    }
    if (!needQuotes) return arg;

    wstring out = L"\"";
    int backslashes = 0;

    for (wchar_t c : arg) {
        if (c == L'\\') {
            backslashes++;
        } else if (c == L'"') {
            out.append(backslashes * 2 + 1, L'\\');
            out.push_back(c);
            backslashes = 0;
        } else {
            out.append(backslashes, L'\\');
            backslashes = 0;
            out.push_back(c);
        }
    }

    out.append(backslashes * 2, L'\\');
    out.push_back(L'"');
    return out;
}

enum RunResult {
    RUN_PASS_WRONG = 0,
    RUN_PASS_OK = 1,
    RUN_TOOL_START_FAILED = -1
};

RunResult runHiddenProcess(const wstring &cmd) {
    STARTUPINFOW si{};
    PROCESS_INFORMATION pi{};
    si.cb = sizeof(si);

    HANDLE hNullOut = CreateFileW(
        L"NUL",
        GENERIC_WRITE,
        FILE_SHARE_WRITE | FILE_SHARE_READ,
        NULL,
        OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL,
        NULL
    );

    HANDLE hNullIn = CreateFileW(
        L"NUL",
        GENERIC_READ,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
        NULL,
        OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL,
        NULL
    );

    if (hNullOut != INVALID_HANDLE_VALUE) {
        si.dwFlags |= STARTF_USESTDHANDLES;
        si.hStdOutput = hNullOut;
        si.hStdError = hNullOut;
        si.hStdInput = (hNullIn != INVALID_HANDLE_VALUE) ? hNullIn : GetStdHandle(STD_INPUT_HANDLE);
    }

    vector<wchar_t> cmdMutable(cmd.begin(), cmd.end());
    cmdMutable.push_back(L'\0');

    BOOL ok = CreateProcessW(
        NULL,
        cmdMutable.data(),
        NULL,
        NULL,
        TRUE,
        CREATE_NO_WINDOW,
        NULL,
        NULL,
        &si,
        &pi
    );

    if (hNullOut != INVALID_HANDLE_VALUE) CloseHandle(hNullOut);
    if (hNullIn != INVALID_HANDLE_VALUE) CloseHandle(hNullIn);

    if (!ok) {
        return RUN_TOOL_START_FAILED;
    }

    WaitForSingleObject(pi.hProcess, INFINITE);

    DWORD exitCode = 1;
    GetExitCodeProcess(pi.hProcess, &exitCode);

    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);

    return exitCode == 0 ? RUN_PASS_OK : RUN_PASS_WRONG;
}

wstring build7zCmd(const Config &cfg, const string &password) {
    wstring exe = utf8ToWide(cfg.sevenzip.empty() ? "7z" : cfg.sevenzip);
    wstring file = utf8ToWide(cfg.file);
    wstring passArg = utf8ToWide("-p" + password);

    wstring cmd;
    cmd += quoteArg(exe);
    cmd += L" t -y ";
    cmd += quoteArg(passArg);
    cmd += L" ";
    cmd += quoteArg(file);
    return cmd;
}

wstring buildUnrarCmd(const Config &cfg, const string &password) {
    wstring exe = utf8ToWide(cfg.unrar);
    wstring file = utf8ToWide(cfg.file);
    wstring passArg = utf8ToWide("-p" + password);

    wstring cmd;
    cmd += quoteArg(exe);
    cmd += L" t -y -idq ";
    cmd += quoteArg(passArg);
    cmd += L" ";
    cmd += quoteArg(file);
    return cmd;
}

wstring buildWinrarCmd(const Config &cfg, const string &password) {
    wstring exe = utf8ToWide(cfg.winrar);
    wstring file = utf8ToWide(cfg.file);
    wstring passArg = utf8ToWide("-p" + password);

    wstring cmd;
    cmd += quoteArg(exe);
    cmd += L" t -ibck -inul -y ";
    cmd += quoteArg(passArg);
    cmd += L" ";
    cmd += quoteArg(file);
    return cmd;
}

bool tryArchivePassword(const Config &cfg, const string &password) {
    string type = archiveType(cfg.file);

    vector<pair<string, wstring>> commands;

    if (type == "rar") {
        if (!cfg.unrar.empty()) commands.push_back({"UnRAR", buildUnrarCmd(cfg, password)});
        if (!cfg.winrar.empty()) commands.push_back({"WinRAR", buildWinrarCmd(cfg, password)});
        commands.push_back({"7z", build7zCmd(cfg, password)});
    } else {
        commands.push_back({"7z", build7zCmd(cfg, password)});
    }

    bool anyToolStarted = false;

    for (auto &item : commands) {
        RunResult result = runHiddenProcess(item.second);

        if (result == RUN_TOOL_START_FAILED) {
            continue;
        }

        anyToolStarted = true;
        return result == RUN_PASS_OK;
    }

    if (!anyToolStarted && !g_hardError.exchange(true)) {
        lock_guard<mutex> lock(g_printMutex);
        cout << "ERROR message=Cannot_start_archive_tool_Check_7z_WinRAR_UnRAR_paths" << endl;
    }

    g_found = true;
    return false;
}

unsigned long long powULL(unsigned long long base, int exp) {
    unsigned long long result = 1;
    for (int i = 0; i < exp; ++i) {
        if (base != 0 && result > ULLONG_MAX / base) {
            return ULLONG_MAX;
        }
        result *= base;
    }
    return result;
}

string candidateFromIndex(const string &charset, unsigned long long index, int length) {
    int base = (int)charset.size();
    string s(length, charset[0]);

    for (int pos = length - 1; pos >= 0; --pos) {
        s[pos] = charset[index % base];
        index /= base;
    }

    return s;
}

unsigned long long totalCombinations(const string &charset, int minLen, int maxLen) {
    unsigned long long total = 0;
    for (int len = minLen; len <= maxLen; ++len) {
        unsigned long long part = powULL((unsigned long long)charset.size(), len);
        if (ULLONG_MAX - total < part) return ULLONG_MAX;
        total += part;
    }
    return total;
}

int findCharIndex(const string &charset, char ch) {
    size_t pos = charset.find(ch);
    if (pos == string::npos) return -1;
    return (int)pos;
}

bool candidateIndexFromValue(const string &charset, const string &value, unsigned long long &outIndex) {
    unsigned long long base = (unsigned long long)charset.size();
    unsigned long long idx = 0;

    for (char ch : value) {
        int pos = findCharIndex(charset, ch);
        if (pos < 0) return false;
        if (base != 0 && idx > (ULLONG_MAX - (unsigned long long)pos) / base) {
            return false;
        }
        idx = idx * base + (unsigned long long)pos;
    }

    outIndex = idx;
    return true;
}

unsigned long long remainingCombinations(const Config &cfg) {
    if (cfg.startValue.empty()) {
        return totalCombinations(cfg.charset, cfg.minLen, cfg.maxLen);
    }

 
    int startLen = (int)cfg.startValue.size();
    unsigned long long startIndex = 0;
    if (!candidateIndexFromValue(cfg.charset, cfg.startValue, startIndex)) {
        return 0;
    }

    unsigned long long total = 0;
    for (int len = startLen; len <= cfg.maxLen; ++len) {
        unsigned long long part = powULL((unsigned long long)cfg.charset.size(), len);
        if (len == startLen) {
            if (startIndex >= part) continue;
            part -= startIndex;
        }
        if (ULLONG_MAX - total < part) return ULLONG_MAX;
        total += part;
    }
    return total;
}

void progressLoop(chrono::steady_clock::time_point start, unsigned long long total, const string &toolMode) {
    unsigned long long lastTried = 0;
    auto lastTime = chrono::steady_clock::now();

    while (!g_found) {
        this_thread::sleep_for(chrono::milliseconds(1000));

        unsigned long long tried = g_tried.load();
        auto currentTime = chrono::steady_clock::now();
        double totalElapsed = chrono::duration<double>(currentTime - start).count();
        double intervalElapsed = chrono::duration<double>(currentTime - lastTime).count();

        double speed = 0.0;
        if (intervalElapsed > 0) {
            speed = (double)(tried - lastTried) / intervalElapsed;
        }

        string current;
        {
            lock_guard<mutex> lock(g_currentMutex);
            current = g_current;
        }

        {
            lock_guard<mutex> lock(g_printMutex);
            cout.setf(ios::fixed);
            cout.precision(2);
            cout << "PROGRESS tried=" << tried
                 << " speed=" << speed
                 << " elapsed=" << totalElapsed
                 << " total=" << total
                 << " current=" << urlSafe(current)
                 << " tool=" << toolMode
                 << endl;
        }

        lastTried = tried;
        lastTime = currentTime;
    }
}

void bruteWorker(const Config &cfg, int length, atomic<unsigned long long> &nextIndex, unsigned long long limit) {
    const unsigned long long batch = 64;

    while (!g_found) {
        unsigned long long startIndex = nextIndex.fetch_add(batch);
        if (startIndex >= limit) break;

        unsigned long long endIndex = min(startIndex + batch, limit);

        for (unsigned long long i = startIndex; i < endIndex && !g_found; ++i) {
            string password = candidateFromIndex(cfg.charset, i, length);
            g_tried++;

            {
                lock_guard<mutex> lock(g_currentMutex);
                g_current = password;
            }

            if (tryArchivePassword(cfg, password)) {
                {
                    lock_guard<mutex> lock(g_currentMutex);
                    g_foundPassword = password;
                }
                g_found = true;
                return;
            }
        }
    }
}

string selectToolLabel(const Config &cfg) {
    string type = archiveType(cfg.file);
    if (type == "rar") {
        if (!cfg.unrar.empty()) return "unrar";
        if (!cfg.winrar.empty()) return "winrar";
        return "7z";
    }
    return "7z";
}

void runBrute(Config cfg) {
    auto start = chrono::steady_clock::now();
    unsigned long long total = remainingCombinations(cfg);
    string toolLabel = selectToolLabel(cfg);

    cout << "STARTED mode=brute workers=" << cfg.workers << " total=" << total
         << " archive=" << archiveType(cfg.file)
         << " tool=" << toolLabel
         << " start=" << (cfg.startValue.empty() ? string("0") : urlSafe(cfg.startValue))
         << endl;

    thread progress(progressLoop, start, total, toolLabel);

    int startLen = cfg.startValue.empty() ? cfg.minLen : (int)cfg.startValue.size();
    unsigned long long startIndexForLen = 0;
    if (!cfg.startValue.empty()) {
        candidateIndexFromValue(cfg.charset, cfg.startValue, startIndexForLen);
    }

    for (int len = cfg.minLen; len <= cfg.maxLen && !g_found; ++len) {
        if (!cfg.startValue.empty() && len < startLen) {
            continue;
        }

        unsigned long long limit = powULL((unsigned long long)cfg.charset.size(), len);
        unsigned long long initialIndex = (!cfg.startValue.empty() && len == startLen) ? startIndexForLen : 0;
        if (initialIndex >= limit) {
            continue;
        }
        atomic<unsigned long long> nextIndex(initialIndex);

        vector<thread> workers;
        for (int i = 0; i < cfg.workers; ++i) {
            workers.emplace_back(bruteWorker, cref(cfg), len, ref(nextIndex), limit);
        }

        for (auto &t : workers) t.join();
    }

    g_found = true;
    if (progress.joinable()) progress.join();

    double elapsed = stod(nowElapsedString(start));
    unsigned long long tried = g_tried.load();
    double speed = elapsed > 0 ? tried / elapsed : 0;

    if (!g_foundPassword.empty()) {
        cout.setf(ios::fixed);
        cout.precision(2);
        cout << "FOUND password=" << urlSafe(g_foundPassword)
             << " tried=" << tried
             << " elapsed=" << elapsed
             << " speed=" << speed
             << endl;
    } else if (!g_hardError.load()) {
        cout.setf(ios::fixed);
        cout.precision(2);
        cout << "NOT_FOUND tried=" << tried
             << " elapsed=" << elapsed
             << " speed=" << speed
             << endl;
    }
}

vector<string> readWordlist(const string &path) {
    vector<string> words;
    ifstream fin(path);
    string line;

    while (getline(fin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (!line.empty()) words.push_back(line);
    }

    return words;
}

void wordlistWorker(const Config &cfg, const vector<string> &words, atomic<unsigned long long> &nextIndex) {
    const unsigned long long batch = 64;

    while (!g_found) {
        unsigned long long startIndex = nextIndex.fetch_add(batch);
        if (startIndex >= words.size()) break;

        unsigned long long endIndex = min<unsigned long long>(startIndex + batch, words.size());

        for (unsigned long long i = startIndex; i < endIndex && !g_found; ++i) {
            string password = words[(size_t)i];
            g_tried++;

            {
                lock_guard<mutex> lock(g_currentMutex);
                g_current = password;
            }

            if (tryArchivePassword(cfg, password)) {
                {
                    lock_guard<mutex> lock(g_currentMutex);
                    g_foundPassword = password;
                }
                g_found = true;
                return;
            }
        }
    }
}

void runWordlist(Config cfg) {
    auto start = chrono::steady_clock::now();
    vector<string> words = readWordlist(cfg.wordlist);
    string toolLabel = selectToolLabel(cfg);

    if (words.empty()) {
        cout << "ERROR message=Wordlist_empty_or_not_found" << endl;
        return;
    }

    cout << "STARTED mode=wordlist workers=" << cfg.workers << " total=" << words.size()
         << " archive=" << archiveType(cfg.file)
         << " tool=" << toolLabel
         << endl;

    thread progress(progressLoop, start, (unsigned long long)words.size(), toolLabel);

    atomic<unsigned long long> nextIndex(0);
    vector<thread> workers;

    for (int i = 0; i < cfg.workers; ++i) {
        workers.emplace_back(wordlistWorker, cref(cfg), cref(words), ref(nextIndex));
    }

    for (auto &t : workers) t.join();

    g_found = true;
    if (progress.joinable()) progress.join();

    double elapsed = stod(nowElapsedString(start));
    unsigned long long tried = g_tried.load();
    double speed = elapsed > 0 ? tried / elapsed : 0;

    if (!g_foundPassword.empty()) {
        cout.setf(ios::fixed);
        cout.precision(2);
        cout << "FOUND password=" << urlSafe(g_foundPassword)
             << " tried=" << tried
             << " elapsed=" << elapsed
             << " speed=" << speed
             << endl;
    } else if (!g_hardError.load()) {
        cout.setf(ios::fixed);
        cout.precision(2);
        cout << "NOT_FOUND tried=" << tried
             << " elapsed=" << elapsed
             << " speed=" << speed
             << endl;
    }
}

Config parseArgs(int argc, char **argv) {
    Config cfg;

    for (int i = 1; i < argc; ++i) {
        string arg = argv[i];

        auto next = [&]() -> string {
            if (i + 1 < argc) return argv[++i];
            return "";
        };

        if (arg == "--mode") cfg.mode = next();
        else if (arg == "--file") cfg.file = next();
        else if (arg == "--charset") cfg.charset = next();
        else if (arg == "--min") cfg.minLen = stoi(next());
        else if (arg == "--max") cfg.maxLen = stoi(next());
        else if (arg == "--workers") cfg.workers = max(1, stoi(next()));
        else if (arg == "--wordlist") cfg.wordlist = next();
        else if (arg == "--sevenzip") cfg.sevenzip = next();
        else if (arg == "--winrar") cfg.winrar = next();
        else if (arg == "--unrar") cfg.unrar = next();
        else if (arg == "--start-value") cfg.startValue = next();
    }

    return cfg;
}

int main(int argc, char **argv) {
    ios::sync_with_stdio(false);

    Config cfg = parseArgs(argc, argv);

    if (cfg.file.empty()) {
        cout << "ERROR message=Missing_file" << endl;
        return 1;
    }

    if (cfg.workers < 1) cfg.workers = 1;
    if (cfg.workers > 64) cfg.workers = 64;

    if (cfg.mode == "brute") {
        if (cfg.charset.empty()) {
            cout << "ERROR message=Charset_empty" << endl;
            return 1;
        }

        if (!cfg.startValue.empty()) {
        
            int startLen = (int)cfg.startValue.size();
            if (cfg.maxLen < 1 || startLen > cfg.maxLen) {
                cout << "ERROR message=Start_value_longer_than_max_length" << endl;
                return 1;
            }
            unsigned long long dummyIndex = 0;
            if (!candidateIndexFromValue(cfg.charset, cfg.startValue, dummyIndex)) {
                cout << "ERROR message=Start_value_contains_character_not_in_charset" << endl;
                return 1;
            }
            cfg.minLen = startLen;
        } else if (cfg.minLen < 1 || cfg.maxLen < cfg.minLen) {
            cout << "ERROR message=Invalid_length" << endl;
            return 1;
        }

        runBrute(cfg);
        return g_hardError.load() ? 2 : 0;
    }

    if (cfg.mode == "wordlist") {
        if (cfg.wordlist.empty()) {
            cout << "ERROR message=Missing_wordlist" << endl;
            return 1;
        }
        runWordlist(cfg);
        return g_hardError.load() ? 2 : 0;
    }

    cout << "ERROR message=Invalid_mode" << endl;
    return 1;
}
