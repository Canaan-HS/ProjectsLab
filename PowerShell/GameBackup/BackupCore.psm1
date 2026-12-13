Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName PresentationFramework

$Roaming = $env:AppData
$Local = $env:LocalAppData
$LocalLow = $Local + "Low"

function DefaultPath {
    # 使用者預設的 LocalLow 目錄路徑
    param (
        [string]$ChildPath
    )

    $Path = Join-Path $LocalLow $ChildPath
    return $Path # 不做路徑檢查
}

function LocalPath {
    param (
        [string]$ChildPath
    )

    $Path = Join-Path $Local $ChildPath
    return $Path
}

function RoamingPath {
    param (
        [string]$ChildPath
    )

    $Path = Join-Path $Roaming $ChildPath
    return $Path
}

function UpperPath {
    param (
        [string]$CurrentPath
    )

    $Path = Split-Path $CurrentPath
    return $Path
}

function CopyFile {
    param (
        [string]$Source,
        [string]$Target
    )

    if (-not(Test-Path $Target)) {
        New-Item $Target -ItemType Directory -Force
    }

    Copy-Item $Source $Target -Recurse -Container -Force
}

function Main {
    # 主要運行邏輯
    param (
        [string]$BackUpPath, # 調用的運行路徑 (備份存檔點)
        [string]$SavePath # 存檔的文件所在路徑 (輸出存檔點)
    )

    $xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="遊戲存檔備份工具"
        WindowStartupLocation="CenterScreen"
        SizeToContent="WidthAndHeight"
        ResizeMode="CanResize"
        Background="#9BDCF5"
        Foreground="#5B3A29"
        FontFamily="Cubic 11, Microsoft JhengHei UI"
        UseLayoutRounding="True"
        SnapsToDevicePixels="True"
        MinWidth="550">
    <Window.Resources>
        <!-- Style for the main action buttons -->
        <Style TargetType="Button" x:Key="ActionButton">
            <Setter Property="Foreground" Value="#5B3A29"/>
            <Setter Property="FontSize" Value="18"/>
            <Setter Property="FontWeight" Value="Bold"/>
            <Setter Property="Margin" Value="0,6"/>
            <Setter Property="Width" Value="260"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="Button">
                        <Grid x:Name="Root" Background="Transparent">
                            <!-- 缺角的像素外框 -->
                            <Border Background="#5B3A29" Margin="4,0"/>
                            <Border Background="#5B3A29" Margin="0,4"/>
                            <Border Margin="4" Background="{TemplateBinding Background}"/>
                            <Border x:Name="Shine" Margin="4" Background="White" Opacity="0"/>
                            <Border Margin="4" BorderBrush="#80FFFFFF" BorderThickness="4,4,0,0"/>
                            <Border Margin="4" BorderBrush="#40000000" BorderThickness="0,0,4,4"/>
                            <DockPanel Margin="16,13">
                                <TextBlock x:Name="Arrow" DockPanel.Dock="Left" Text="▶" Width="24" Visibility="Hidden" VerticalAlignment="Center"/>
                                <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center" Margin="0,0,24,0"/>
                            </DockPanel>
                        </Grid>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="Arrow" Property="Visibility" Value="Visible"/>
                                <Setter TargetName="Shine" Property="Opacity" Value="0.25"/>
                            </Trigger>
                            <Trigger Property="IsKeyboardFocused" Value="True">
                                <Setter TargetName="Arrow" Property="Visibility" Value="Visible"/>
                            </Trigger>
                            <Trigger Property="IsPressed" Value="True">
                                <Setter TargetName="Root" Property="RenderTransform">
                                    <Setter.Value>
                                        <TranslateTransform Y="3"/>
                                    </Setter.Value>
                                </Setter>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
        </Style>

        <!-- Style for the folder icon buttons -->
        <Style TargetType="Button" x:Key="FolderButton">
            <Setter Property="Background" Value="#F6C35B"/>
            <Setter Property="Width" Value="52"/>
            <Setter Property="Cursor" Value="Hand"/>
            <Setter Property="Template">
                <Setter.Value>
                    <ControlTemplate TargetType="Button">
                        <Border Background="{TemplateBinding Background}" BorderBrush="#5B3A29" BorderThickness="3,0,0,0">
                            <!-- 像素資料夾圖示 -->
                            <Path Data="M0,0 H10 V4 H24 V18 H0 Z" Fill="#FFF0C2" Stroke="#5B3A29" StrokeThickness="2"
                                  HorizontalAlignment="Center" VerticalAlignment="Center"/>
                        </Border>
                    </ControlTemplate>
                </Setter.Value>
            </Setter>
            <Style.Triggers>
                <Trigger Property="IsMouseOver" Value="True">
                    <Setter Property="Background" Value="#FFDD8A"/>
                </Trigger>
            </Style.Triggers>
        </Style>

        <!-- 路徑欄位外框 -->
        <Style TargetType="Border" x:Key="PathFrame">
            <Setter Property="Background" Value="#FFFAE6"/>
            <Setter Property="BorderBrush" Value="#5B3A29"/>
            <Setter Property="BorderThickness" Value="3"/>
        </Style>

        <Style TargetType="TextBox">
            <Setter Property="Background" Value="Transparent"/>
            <Setter Property="Foreground" Value="#5B3A29"/>
            <Setter Property="BorderThickness" Value="0"/>
            <Setter Property="Padding" Value="8,8"/>
            <Setter Property="FontSize" Value="15"/>
            <Setter Property="VerticalContentAlignment" Value="Center"/>
        </Style>
    </Window.Resources>

    <Grid>
        <Grid.RowDefinitions>
            <RowDefinition Height="*"/>
            <RowDefinition Height="32"/>
        </Grid.RowDefinitions>

        <!-- 草地與泥土 -->
        <Grid Grid.Row="1">
            <Rectangle Fill="#A9713F"/>
            <Rectangle Height="16" VerticalAlignment="Top">
                <Rectangle.Fill>
                    <DrawingBrush TileMode="Tile" Viewport="0,0,24,16" ViewportUnits="Absolute" Viewbox="0,0,24,16" ViewboxUnits="Absolute">
                        <DrawingBrush.Drawing>
                            <GeometryDrawing Brush="#6CC24A" Geometry="M0,0 H24 V8 H20 V12 H16 V8 H12 V16 H8 V8 H4 V12 H0 Z"/>
                        </DrawingBrush.Drawing>
                    </DrawingBrush>
                </Rectangle.Fill>
            </Rectangle>
        </Grid>

        <!-- 木框對話視窗 -->
        <Border Margin="20,20,20,16" BorderBrush="#5B3A29" BorderThickness="4" VerticalAlignment="Top">
            <Border BorderBrush="#D98E48" BorderThickness="8">
                <Border BorderBrush="#5B3A29" BorderThickness="3" Background="#FFF0C2">
                    <StackPanel Margin="20,16">

                        <Border Background="#D98E48" BorderBrush="#5B3A29" BorderThickness="3" HorizontalAlignment="Center" Padding="24,6" Margin="0,0,0,14">
                            <TextBlock Text="★ 冒險紀錄簿 ★" FontSize="22" FontWeight="Bold" Foreground="#FFFAE6"/>
                        </Border>

                        <!-- Backup Path Input -->
                        <TextBlock Text="◆ 備份路徑:" FontWeight="Bold" FontSize="16" Margin="0,0,0,5"/>
                        <Border Style="{StaticResource PathFrame}">
                            <Grid>
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="Auto"/>
                                </Grid.ColumnDefinitions>
                                <TextBox Grid.Column="0" Text="$BackUpPath" IsReadOnly="True"/>
                                <Button Grid.Column="1" Name="OpenBackUpPath" ToolTip="開啟備份資料夾" Style="{StaticResource FolderButton}"/>
                            </Grid>
                        </Border>

                        <!-- Save Path Input -->
                        <TextBlock Text="◆ 存檔路徑:" FontWeight="Bold" FontSize="16" Margin="0,15,0,5"/>
                        <Border Style="{StaticResource PathFrame}">
                            <Grid>
                                <Grid.ColumnDefinitions>
                                    <ColumnDefinition Width="*"/>
                                    <ColumnDefinition Width="Auto"/>
                                </Grid.ColumnDefinitions>
                                <TextBox Grid.Column="0" Text="$SavePath" IsReadOnly="True"/>
                                <Button Grid.Column="1" Name="OpenSavePath" ToolTip="開啟存檔資料夾" Style="{StaticResource FolderButton}"/>
                            </Grid>
                        </Border>

                        <!-- Main Action Buttons -->
                        <StackPanel HorizontalAlignment="Center" Margin="0,18,0,0">
                            <Button Name="BackupSave" Content="備份存檔" Background="#8FD45A" Style="{StaticResource ActionButton}"/>
                            <Button Name="RestoreSave" Content="恢復存檔" Background="#FFB347" Style="{StaticResource ActionButton}"/>
                        </StackPanel>

                    </StackPanel>
                </Border>
            </Border>
        </Border>
    </Grid>
</Window>
"@

    $reader = New-Object System.IO.StringReader($xaml)
    $xmlReader = [System.Xml.XmlReader]::Create($reader)
    $window = [Windows.Markup.XamlReader]::Load($xmlReader)

    $removeTarget = [System.Collections.Generic.HashSet[string]]::new(
        [string[]]@(
            "Unity", "Player.log", "Player-prev.log", "output_log.txt"
        ),
        [System.StringComparer]::OrdinalIgnoreCase
    )

    $BackUpParent = Split-Path $BackUpPath
    function BackUpErrorShow {
        [System.Windows.Forms.MessageBox]::Show("路徑錯誤", "找不到存檔相關路徑", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error)
    }
    $window.FindName("OpenBackUpPath").Add_Click({
            if (Test-Path $BackUpPath) { Start-Process $BackUpPath } else { BackUpErrorShow }
        })
    $window.FindName("BackupSave").Add_Click({
            if (Test-Path $SavePath) {
                Get-ChildItem -Path $SavePath -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
                    if ($removeTarget.Contains($_.Name)) {
                        try {
                            Remove-Item -Path $_.FullName -Recurse -Force -ErrorAction Stop
                        }
                        catch {}
                    }
                }

                CopyFile $SavePath $BackUpParent
                $expectedBackupPath = Join-Path $BackUpParent (Split-Path $SavePath -Leaf)
                if (Test-Path $expectedBackupPath) {
                    [System.Windows.Forms.MessageBox]::Show("備份成功", "操作提示", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information)
                }
                else {
                    BackUpErrorShow
                }
            }
            else {
                BackUpErrorShow
            }
        })

    $SaveParent = Split-Path $SavePath
    function SaveErrorShow {
        [System.Windows.Forms.MessageBox]::Show("路徑錯誤", "找不到備份相關路徑", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error)
    }
    $window.FindName("OpenSavePath").Add_Click({
            if (Test-Path $SavePath) { Start-Process $SavePath } else { SaveErrorShow }
        })
    $window.FindName("RestoreSave").Add_Click({
            if (Test-Path $BackUpPath) {
                CopyFile $BackUpPath $SaveParent
                if (Test-Path $SavePath) {
                    [System.Windows.Forms.MessageBox]::Show("恢復成功", "操作提示", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information)
                }
                else {
                    SaveErrorShow
                }
            }
            else {
                SaveErrorShow
            }
        })

    try {
        $window.ShowDialog()
    }
    finally {
        $window.Close()
    }
}